/** Раздел «Квалификация»: проекты, раскрытая строка со всеми полями, создание и удаление. Вёрстка по макету `nPQx2`. */
import { toReferenceCommand } from './commands.js';
import { confirm, promptFields } from './dialogs.js';
import { button, cell, editedCell, footerNote, headRow, icon, make, markInvalid, searchField } from './dom.js';
import { runEdit } from './edit-flow.js';
import { canDeleteProject, formatEdited } from './reference-model.js';

const COLUMNS = [
    { width: 24 },
    { label: 'Проект' },
    { label: 'Факультет', width: 200 },
    { label: 'Цена', width: 130, end: true },
    { label: 'Срок', width: 140 },
    { label: 'Программ', width: 100, end: true },
    { label: 'Изменено', width: 170 },
    { width: 40, end: true },
];

const NBSP = ' ';
const ALL_FACULTIES = '';

/** Поля раскрытой строки: `read` - поле ответа, `write` - поле запроса (`null` - только чтение). */
const FIELD_ROWS = [
    [
        { key: 'name', label: 'Название', grow: true },
        { key: 'faculty', label: 'Факультет', width: 220 },
        { key: 'price', label: 'Цена, ₽', width: 140, numeric: true },
        { key: 'duration', label: 'Срок', width: 140 },
    ],
    [
        { key: 'intro', label: 'Вступительная речь', grow: true, area: true },
        { key: 'shortDescription', label: 'Краткое описание', grow: true, area: true },
    ],
    [
        { key: 'paymentOptions', label: 'Варианты оплаты', grow: true },
        { key: 'presentation', label: 'Презентация', width: 220, write: 'presentation' },
        { key: 'curriculum', label: 'Учебный план', width: 220, write: 'curriculum' },
        { key: 'notes', label: 'Заметки', grow: true },
    ],
];

function money(value) {
    if (value === null || value === undefined) return '—';
    return `${new Intl.NumberFormat('ru-RU').format(value).replace(/\s/g, NBSP)}${NBSP}₽`;
}

function fieldText(item, field) {
    const value = item[field.key];
    if (value === null || value === undefined) return '';
    return field.numeric ? String(value).replace('.', ',') : String(value);
}

export function applyEntityResponse(grid, entity) {
    grid.apply(entity);
}

export async function mountQualificationGrid(host, { api, ui, toolbar }) {
    let items = [];
    let query = '';
    let faculty = ALL_FACULTIES;
    let destroyed = false;
    const expanded = new Set();
    const groups = new Map();

    const table = make('div', 'rt');
    const body = make('div', 'rt-body');
    table.append(headRow(COLUMNS), body);
    host.append(table, footerNote('Проект привязывается к программе в её поле «Проект «Квалификация»». Удалить можно проект без привязанных программ.'));

    const filter = make('label', 'rt-chip rt-filter');
    const select = make('select', 'rt-filter-select');
    select.setAttribute('aria-label', 'Фильтр по факультету');
    select.addEventListener('change', () => {
        faculty = select.value;
        render();
    });
    filter.append(select, icon('chevron-down'));
    toolbar.append(
        searchField('Поиск по названию', (value) => {
            query = value.trim().toLowerCase();
            render();
        }),
        filter,
        make('div', 'rt-spacer'),
        button('Новый проект', { iconName: 'plus', onClick: () => void create() }),
    );

    function refreshFilter() {
        const names = [...new Set(items.map((item) => item.faculty).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ru'));
        if (faculty !== ALL_FACULTIES && !names.includes(faculty)) faculty = ALL_FACULTIES;
        select.replaceChildren(
            ...[{ value: ALL_FACULTIES, label: 'Факультет: все' }, ...names.map((name) => ({ value: name, label: name }))].map(({ value, label }) => {
                const option = make('option', undefined, label);
                option.value = value;
                return option;
            }),
        );
        select.value = faculty;
    }

    async function reload() {
        items = await api.listQualificationProjects();
        if (destroyed) return;
        ui.setCount('qualification', items.length);
        refreshFilter();
        render();
    }

    function apply(entity) {
        if (!entity || typeof entity.id !== 'string') return;
        const index = items.findIndex((item) => item.id === entity.id);
        if (index < 0) {
            items.push(entity);
            expanded.add(entity.id);
            refreshFilter();
            render();
            return;
        }
        items[index] = { ...items[index], ...entity };
        refreshFilter();
        const group = groups.get(entity.id);
        if (!group) return;
        group.refresh(items[index]);
    }

    async function saveField(item, field, input) {
        if (field.write === null) return;
        const current = items.find((entry) => entry.id === item.id) ?? item;
        const raw = input.value;
        if (raw.trim() === fieldText(current, field).trim()) return;
        const edit = { entity: 'project', action: 'update', id: current.id, version: current.version, field: field.write ?? field.key, value: raw };
        const saved = await runEdit({
            ui,
            work: () => api.send(toReferenceCommand(edit)),
            onEntity: apply,
            reload,
            onFieldErrors: (errors) => {
                const message = errors[field.write ?? field.key] ?? errors[field.key];
                markInvalid(input, message ?? 'Проверьте значение');
            },
        });
        if (saved) {
            markInvalid(input, null);
            apply(saved);
        }
    }

    function fieldBox(item, field) {
        const wrap = make('div', 'rt-field');
        if (field.grow) wrap.classList.add('rt-fill');
        else wrap.style.width = `${field.width}px`;
        wrap.append(make('span', 'rt-field-label', field.label));
        const input = make(field.area ? 'textarea' : 'input', field.area ? 'rt-input rt-textarea' : 'rt-input');
        if (!field.area) input.type = 'text';
        input.value = fieldText(item, field);
        input.dataset.field = field.key;
        input.setAttribute('aria-label', field.label);
        if (field.write === null) {
            input.disabled = true;
            input.title = 'Поле пока нельзя править в редакторе';
        } else {
            input.addEventListener('change', () => void saveField(item, field, input));
        }
        wrap.append(input);
        return wrap;
    }

    function summaryRow(item, isOpen, onToggle) {
        const node = make('div', isOpen ? 'rt-row rt-row-open' : 'rt-row');
        const chevron = cell(24);
        const toggle = make('button', 'rt-icon-btn rt-chevron');
        toggle.type = 'button';
        toggle.setAttribute('aria-expanded', String(isOpen));
        toggle.setAttribute('aria-label', `${isOpen ? 'Свернуть' : 'Раскрыть'} проект «${item.name}»`);
        toggle.append(icon(isOpen ? 'chevron-down' : 'chevron-right'));
        toggle.addEventListener('click', onToggle);
        chevron.append(toggle);
        const name = cell(null);
        name.append(make('span', 'rt-name', item.name));
        const fac = cell(200);
        fac.append(make('span', 'rt-small', item.faculty ?? '—'));
        const price = cell(130, { end: true });
        price.append(make('span', 'rt-price', money(item.price)));
        const duration = cell(140);
        duration.append(make('span', 'rt-small', item.duration ?? '—'));
        const programs = cell(100, { end: true });
        programs.append(make('span', item.programsCount === 0 ? 'rt-num rt-num-zero' : 'rt-num', String(item.programsCount)));
        const edited = cell(170);
        edited.append(editedCell(formatEdited(item.updatedBy, item.updatedAt)));
        const actions = cell(40, { end: true });
        const deletable = canDeleteProject(item);
        const trash = make('button', deletable ? 'rt-icon-btn rt-icon-btn-danger' : 'rt-icon-btn');
        trash.type = 'button';
        trash.append(icon('trash-2'));
        trash.setAttribute('aria-label', `Удалить проект «${item.name}»`);
        if (deletable) trash.addEventListener('click', () => void remove(item));
        else {
            trash.disabled = true;
            trash.title = 'Нельзя удалить: к проекту привязаны программы';
        }
        actions.append(trash);
        node.append(chevron, name, fac, price, duration, programs, edited, actions);
        return node;
    }

    function detail(item) {
        const node = make('div', 'rt-detail');
        for (const fields of FIELD_ROWS) {
            const row = make('div', 'rt-detail-row');
            for (const field of fields) row.append(fieldBox(item, field));
            node.append(row);
        }
        const linked = make('div', 'rt-linked');
        linked.append(make('span', 'rt-field-label', 'Привязан к программам'));
        const chips = make('div', 'rt-chips');
        chips.append(make('span', 'rt-linked-chip', `${item.programsCount} программ`));
        linked.append(chips, make('span', 'rt-linked-hint', 'Привязка меняется в поле «Проект «Квалификация»» у программы.'));
        node.append(linked);
        return node;
    }

    function group(item) {
        const node = make('div', 'rt-group');
        let current = item;
        let summary = null;
        let panel = null;
        const toggle = () => {
            if (expanded.has(item.id)) expanded.delete(item.id);
            else expanded.add(item.id);
            build();
        };
        function build() {
            const isOpen = expanded.has(item.id);
            summary = summaryRow(current, isOpen, toggle);
            panel = isOpen ? detail(current) : null;
            node.replaceChildren(...(panel ? [summary, panel] : [summary]));
        }
        build();
        groups.set(item.id, {
            refresh(next) {
                current = next;
                const isOpen = expanded.has(item.id);
                const fresh = summaryRow(current, isOpen, toggle);
                summary.replaceWith(fresh);
                summary = fresh;
                if (!panel) return;
                for (const input of panel.querySelectorAll('[data-field]')) {
                    if (document.activeElement === input) continue;
                    const field = FIELD_ROWS.flat().find((entry) => entry.key === input.dataset.field);
                    if (field) input.value = fieldText(current, field);
                }
            },
        });
        return node;
    }

    async function create() {
        const values = await promptFields({
            title: 'Новый проект «Квалификация»',
            fields: [
                { key: 'name', label: 'Название', required: true },
                { key: 'faculty', label: 'Факультет' },
            ],
            confirmLabel: 'Создать',
        });
        if (!values) return;
        const saved = await runEdit({
            ui,
            work: () =>
                api.send(toReferenceCommand({ entity: 'project', action: 'create', changes: { name: values.name, faculty: values.faculty } })),
            reload,
        });
        if (saved) apply(saved);
    }

    async function remove(item) {
        const ok = await confirm({
            title: 'Удалить проект?',
            text: `«${item.name}» будет удалён. Это действие нельзя отменить.`,
            confirmLabel: 'Удалить',
            danger: true,
        });
        if (!ok) return;
        const current = items.find((entry) => entry.id === item.id) ?? item;
        const done = await runEdit({
            ui,
            work: async () => {
                await api.send(toReferenceCommand({ entity: 'project', action: 'delete', id: current.id, version: current.version }));
                return true;
            },
            onEntity: apply,
            reload,
        });
        if (done) {
            items = items.filter((entry) => entry.id !== item.id);
            expanded.delete(item.id);
            ui.setCount('qualification', items.length);
            refreshFilter();
            render();
        }
    }

    function render() {
        groups.clear();
        const rows = items.filter(
            (item) => item.name.toLowerCase().includes(query) && (faculty === ALL_FACULTIES || item.faculty === faculty),
        );
        body.replaceChildren(...rows.map(group));
        if (rows.length === 0) body.append(make('div', 'rt-empty', query || faculty ? 'Ничего не найдено.' : 'Проектов пока нет.'));
    }

    await reload();
    return {
        apply,
        reload,
        destroy() {
            destroyed = true;
        },
    };
}
