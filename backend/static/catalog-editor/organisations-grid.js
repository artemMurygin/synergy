/** Раздел «Организации»: таблица, правка названия в строке, создание, удаление. Вёрстка по макету `CEDzU`. */
import { toReferenceCommand } from './commands.js';
import { confirm, confirmEditImpact, promptFields } from './dialogs.js';
import { button, cell, editedCell, footerNote, headRow, icon, make, searchField } from './dom.js';
import { guard, runEdit } from './edit-flow.js';
import { canDeleteOrganisation, formatEdited } from './reference-model.js';

const COLUMNS = [
    { label: 'Название' },
    { label: 'Программ', width: 120, end: true },
    { label: 'Курсов', width: 120, end: true },
    { label: 'Изменено', width: 200 },
    { width: 48, end: true },
];

const FOOTER =
    'Удалить можно только организацию без программ и курсов. Переименование обновит описания всех её записей в поиске.';

function count(value) {
    return make('span', value === 0 ? 'rt-num rt-num-zero' : 'rt-num', String(value));
}

/** Подменяет строку актуальной сущностью (ответ правки или `current` из 409) и перерисовывает таблицу. */
export function applyEntityResponse(grid, entity) {
    grid.apply(entity);
}

export async function mountOrganisationsGrid(host, { api, ui, toolbar }) {
    let items = [];
    let query = '';
    let editingId = null;
    let destroyed = false;

    const table = make('div', 'rt');
    const body = make('div', 'rt-body');
    table.append(headRow(COLUMNS), body);
    host.append(table, footerNote(FOOTER));

    const search = searchField('Поиск по названию', (value) => {
        query = value.trim().toLowerCase();
        render();
    });
    toolbar.append(search, make('div', 'rt-spacer'), button('Добавить организацию', { iconName: 'plus', onClick: () => void create() }));

    const visible = () => items.filter((item) => item.name.toLowerCase().includes(query));

    function setCount() {
        ui.setCount('organisations', items.length);
    }

    async function reload() {
        items = await api.listOrganisations();
        if (destroyed) return;
        setCount();
        render();
    }

    function apply(entity) {
        if (!entity || typeof entity.id !== 'string') return;
        const index = items.findIndex((item) => item.id === entity.id);
        if (index >= 0) items[index] = { ...items[index], ...entity };
        else items.push(entity);
        editingId = null;
        render();
    }

    async function rename(item, input) {
        const name = input.value.trim();
        editingId = null;
        if (name === '' || name === item.name) {
            render();
            return;
        }
        const edit = { entity: 'organisation', action: 'update', id: item.id, version: item.version, field: 'name', value: name };
        const confirmed = await guard(ui, () =>
            confirmEditImpact(api, edit, {
                title: 'Переименовать организацию?',
                text: `«${item.name}» станет «${name}».`,
                confirmLabel: 'Переименовать',
            }),
        );
        if (!confirmed) {
            render();
            return;
        }
        const saved = await runEdit({ ui, work: () => api.send(toReferenceCommand(edit)), onEntity: apply, reload });
        if (saved) apply(saved);
        else render();
    }

    async function create() {
        const values = await promptFields({
            title: 'Новая организация',
            fields: [{ key: 'name', label: 'Название', required: true }],
            confirmLabel: 'Создать',
        });
        if (!values) return;
        const saved = await runEdit({
            ui,
            work: () => api.send(toReferenceCommand({ entity: 'organisation', action: 'create', changes: { name: values.name } })),
            reload,
        });
        if (saved) apply(saved);
    }

    async function remove(item) {
        const ok = await confirm({
            title: 'Удалить организацию?',
            text: `«${item.name}» будет удалена. Это действие нельзя отменить.`,
            confirmLabel: 'Удалить',
            danger: true,
        });
        if (!ok) return;
        const done = await runEdit({
            ui,
            work: async () => {
                await api.send(toReferenceCommand({ entity: 'organisation', action: 'delete', id: item.id, version: item.version }));
                return true;
            },
            onEntity: apply,
            reload,
        });
        if (done) {
            items = items.filter((entry) => entry.id !== item.id);
            setCount();
            render();
        }
    }

    function nameCell(item) {
        const node = cell(null);
        if (editingId === item.id) {
            const input = make('input', 'rt-input rt-input-active');
            input.type = 'text';
            input.value = item.name;
            input.setAttribute('aria-label', 'Название организации');
            let done = false;
            const finish = (commit) => {
                if (done) return;
                done = true;
                if (commit) void rename(item, input);
                else {
                    editingId = null;
                    render();
                }
            };
            input.addEventListener('keydown', (event) => {
                if (event.key === 'Enter') finish(true);
                else if (event.key === 'Escape') finish(false);
            });
            input.addEventListener('blur', () => finish(true));
            node.append(input);
            queueMicrotask(() => {
                input.focus();
                input.select();
            });
            return node;
        }
        const label = make('button', 'rt-name-btn', item.name);
        label.type = 'button';
        label.title = 'Нажмите, чтобы переименовать';
        label.addEventListener('click', () => {
            editingId = item.id;
            render();
        });
        node.append(label);
        return node;
    }

    function row(item) {
        const node = make('div', editingId === item.id ? 'rt-row rt-row-active' : 'rt-row');
        const programs = cell(120, { end: true });
        programs.append(count(item.programsCount));
        const courses = cell(120, { end: true });
        courses.append(count(item.coursesCount));
        const edited = cell(200);
        edited.append(editedCell(formatEdited(item.updatedBy, item.updatedAt)));
        const actions = cell(48, { end: true });
        const deletable = canDeleteOrganisation(item);
        const trash = make('button', deletable ? 'rt-icon-btn rt-icon-btn-danger' : 'rt-icon-btn');
        trash.type = 'button';
        trash.append(icon('trash-2'));
        trash.setAttribute('aria-label', `Удалить организацию «${item.name}»`);
        if (deletable) trash.addEventListener('click', () => void remove(item));
        else {
            trash.disabled = true;
            trash.title = 'Нельзя удалить: на организацию ссылаются программы или курсы';
        }
        actions.append(trash);
        node.append(nameCell(item), programs, courses, edited, actions);
        return node;
    }

    function render() {
        const rows = visible();
        body.replaceChildren(...rows.map(row));
        if (rows.length === 0) body.append(make('div', 'rt-empty', query ? 'Ничего не найдено.' : 'Организаций пока нет.'));
    }

    await reload();
    const grid = {
        apply,
        reload,
        destroy() {
            destroyed = true;
        },
    };
    return grid;
}
