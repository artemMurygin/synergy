/** Раздел «Справочники»: четыре справочника слева, таблица значений справа. Вёрстка по макету `TAqyH`, диалог - `ECF12`. */
import { toReferenceCommand } from './commands.js';
import { confirm, confirmEditImpact, confirmImpact, promptFields } from './dialogs.js';
import { button, cell, footerNote, headRow, icon, make } from './dom.js';
import { guard, runEdit } from './edit-flow.js';
import { DICTIONARY_META, GROUP_CODES, GROUP_LABELS, impactEntityOf, swapOrder, toggleGroup } from './reference-model.js';

const SLUGS = Object.keys(DICTIONARY_META);

function columnsFor(meta) {
    return [
        { label: 'Порядок', width: 72 },
        { label: 'Код', width: 180 },
        { label: 'Название' },
        ...(meta.groups ? [{ label: 'Группы поиска', width: 370 }] : []),
        { label: meta.usageLabel, width: 90, end: true },
        { width: 32, end: true },
    ];
}

export function applyEntityResponse(grid, entity) {
    grid.apply(entity);
}

export async function mountDictionariesGrid(host, { api, ui }) {
    let data = await api.getDictionaries();
    let slug = SLUGS[0];
    let editing = null;
    let destroyed = false;

    const layout = make('div', 'dict');
    const nav = make('nav', 'dict-nav');
    nav.setAttribute('aria-label', 'Справочники');
    const main = make('div', 'dict-main');
    layout.append(nav, main);
    host.append(layout);

    const entriesOf = (key = slug) => data.dictionaries?.[DICTIONARY_META[key].key] ?? [];

    async function reload() {
        data = await api.getDictionaries();
        if (destroyed) return;
        render();
    }

    function apply(entity) {
        if (!entity || typeof entity.id !== 'number') return;
        const list = entriesOf();
        const index = list.findIndex((entry) => entry.id === entity.id);
        if (index >= 0) list[index] = { ...list[index], ...entity };
        else list.push(entity);
        editing = null;
        render();
    }

    function patchEdit(entry, field, value) {
        return { entity: 'dictionary', dictionary: slug, action: 'update', id: entry.id, version: entry.version, field, value };
    }

    async function save(entry, field, value, copy) {
        const edit = patchEdit(entry, field, value);
        const confirmed = await guard(ui, () => confirmEditImpact(api, edit, copy));
        if (!confirmed) {
            render();
            return;
        }
        const saved = await runEdit({ ui, work: () => api.send(toReferenceCommand(edit)), onEntity: apply, reload });
        if (saved) apply(saved);
        else render();
    }

    function commitText(entry, field, raw) {
        const value = raw.trim();
        editing = null;
        if (value === '' || value === entry[field]) {
            render();
            return;
        }
        const meta = DICTIONARY_META[slug];
        void save(entry, field, value, {
            title: field === 'name' ? `Переименовать ${meta.nominative}?` : undefined,
            text: field === 'name' ? `«${entry.name}» станет «${value}».` : undefined,
            confirmLabel: 'Переименовать',
        });
    }

    async function move(entry, direction) {
        const pair = swapOrder(entriesOf(), entry.id, direction);
        if (!pair) return;
        const meta = DICTIONARY_META[slug];
        const ok = await guard(ui, async () => {
            const impact = await api.impact(impactEntityOf({ entity: 'dictionary', dictionary: slug }), String(entry.id));
            return confirmImpact(impact, {
                title: `Изменить порядок: ${meta.nominative}?`,
                text: `«${entry.name}» сдвинется ${direction === 'up' ? 'выше' : 'ниже'} в списке.`,
                confirmLabel: 'Сдвинуть',
            });
        });
        if (!ok) return;
        const list = entriesOf();
        const done = await runEdit({
            ui,
            work: async () => {
                const updated = [];
                for (const patch of pair) {
                    const target = list.find((item) => item.id === patch.id);
                    updated.push(await api.send(toReferenceCommand(patchEdit(target, 'sortOrder', patch.sortOrder))));
                }
                return updated;
            },
            onEntity: apply,
            reload,
        });
        if (done) for (const entity of done) apply(entity);
        else await reload();
    }

    async function toggle(entry, code) {
        const groups = toggleGroup(entry.groups, code);
        const saved = await runEdit({
            ui,
            work: () => api.send(toReferenceCommand(patchEdit(entry, 'groups', groups))),
            onEntity: apply,
            reload,
        });
        if (saved) apply(saved);
    }

    async function create() {
        const meta = DICTIONARY_META[slug];
        const values = await promptFields({
            title: meta.createLabel,
            text: 'Код нужен для загрузки из таблиц и не показывается клиенту. Название видит агент и менеджер.',
            fields: [
                { key: 'code', label: 'Код', required: true },
                { key: 'name', label: 'Название', required: true },
            ],
            confirmLabel: 'Добавить',
        });
        if (!values) return;
        const order = entriesOf().reduce((max, entry) => Math.max(max, entry.sortOrder), -1) + 1;
        const changes = { code: values.code, name: values.name, sortOrder: order, ...(meta.groups ? { groups: [] } : {}) };
        const saved = await runEdit({
            ui,
            work: () => api.send(toReferenceCommand({ entity: 'dictionary', dictionary: slug, action: 'create', changes })),
            reload,
        });
        if (saved) apply(saved);
    }

    async function remove(entry) {
        const ok = await confirm({
            title: 'Удалить значение?',
            text: `«${entry.name}» (${entry.code}) будет удалено. Это действие нельзя отменить.`,
            confirmLabel: 'Удалить',
            danger: true,
        });
        if (!ok) return;
        const done = await runEdit({
            ui,
            work: async () => {
                await api.send(toReferenceCommand({ entity: 'dictionary', dictionary: slug, action: 'delete', id: entry.id, version: entry.version }));
                return true;
            },
            onEntity: apply,
            reload,
        });
        if (done) {
            const list = entriesOf();
            list.splice(
                list.findIndex((item) => item.id === entry.id),
                1,
            );
            render();
        }
    }

    function inline(entry, field, className, mono) {
        const node = cell(field === 'code' ? 180 : null);
        const active = editing && editing.id === entry.id && editing.field === field;
        if (!active) {
            const label = make('button', `rt-name-btn ${mono ? 'rt-code' : 'rt-plain'}`, entry[field]);
            label.type = 'button';
            label.title = 'Нажмите, чтобы изменить';
            label.addEventListener('click', () => {
                editing = { id: entry.id, field };
                render();
            });
            node.append(label);
            return node;
        }
        const input = make('input', `rt-input rt-input-active ${className}`);
        input.type = 'text';
        input.value = entry[field];
        input.setAttribute('aria-label', field === 'code' ? 'Код' : 'Название');
        let done = false;
        const finish = (commit) => {
            if (done) return;
            done = true;
            if (commit) commitText(entry, field, input.value);
            else {
                editing = null;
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

    function arrow(entry, direction, disabled) {
        const node = make('button', 'rt-icon-btn rt-arrow');
        node.type = 'button';
        node.append(icon(direction === 'up' ? 'arrow-up' : 'arrow-down'));
        node.setAttribute('aria-label', direction === 'up' ? `Поднять «${entry.name}» выше` : `Опустить «${entry.name}» ниже`);
        if (disabled) node.disabled = true;
        else node.addEventListener('click', () => void move(entry, direction));
        return node;
    }

    function row(entry, index, list, meta) {
        const node = make('div', editing && editing.id === entry.id ? 'rt-row rt-row-active' : 'rt-row');
        const order = cell(72, { className: 'rt-order' });
        order.append(arrow(entry, 'up', index === 0), arrow(entry, 'down', index === list.length - 1));
        const cells = [order, inline(entry, 'code', 'rt-code', true), inline(entry, 'name', '', false)];
        if (meta.groups) {
            const groups = cell(330, { className: 'rt-pills' });
            for (const code of GROUP_CODES) {
                const on = (entry.groups ?? []).includes(code);
                const pill = make('button', on ? 'rt-pill rt-pill-on' : 'rt-pill', GROUP_LABELS[code]);
                pill.type = 'button';
                pill.setAttribute('aria-pressed', String(on));
                pill.addEventListener('click', () => void toggle(entry, code));
                groups.append(pill);
            }
            cells.push(groups);
        }
        const usage = cell(90, { end: true });
        usage.append(make('span', entry.usageCount === 0 ? 'rt-num rt-num-zero' : 'rt-num', String(entry.usageCount)));
        const actions = cell(32, { end: true });
        const deletable = entry.usageCount === 0;
        const trash = make('button', deletable ? 'rt-icon-btn rt-icon-btn-danger' : 'rt-icon-btn');
        trash.type = 'button';
        trash.append(icon('trash-2'));
        trash.setAttribute('aria-label', `Удалить значение «${entry.name}»`);
        if (deletable) trash.addEventListener('click', () => void remove(entry));
        else {
            trash.disabled = true;
            trash.title = 'Нельзя удалить: значение используется';
        }
        actions.append(trash);
        node.append(...cells, usage, actions);
        return node;
    }

    function renderNav() {
        nav.replaceChildren(
            ...SLUGS.map((key) => {
                const meta = DICTIONARY_META[key];
                const item = make('button', key === slug ? 'dict-nav-item dict-nav-active' : 'dict-nav-item');
                item.type = 'button';
                item.setAttribute('aria-current', String(key === slug));
                item.append(make('span', 'dict-nav-label', meta.title), make('span', 'dict-nav-count', String(entriesOf(key).length)));
                item.addEventListener('click', () => {
                    slug = key;
                    editing = null;
                    render();
                });
                return item;
            }),
        );
    }

    function render() {
        const meta = DICTIONARY_META[slug];
        const list = [...entriesOf()].sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
        renderNav();
        const head = make('div', 'dict-head');
        const text = make('div', 'dict-head-text');
        text.append(make('h2', 'dict-title', meta.title), make('p', 'dict-hint', meta.hint));
        head.append(text, button(meta.createLabel, { iconName: 'plus', onClick: () => void create() }));
        const table = make('div', 'rt');
        const body = make('div', 'rt-body');
        body.append(...list.map((entry, index) => row(entry, index, list, meta)));
        if (list.length === 0) body.append(make('div', 'rt-empty', 'Значений пока нет.'));
        table.append(headRow(columnsFor(meta)), body);
        const footer = make('div', 'rt-footer');
        footer.append(
            footerNote('Код можно менять: связи с вариантами сохраняются. Но значение листа со старым кодом при загрузке из Google-таблиц станет неизвестным.'),
            footerNote(`Удалить можно только значение, которое не используется. Смена названия обновит описания всех записей с этим значением в поиске.`),
        );
        main.replaceChildren(head, table, footer);
    }

    render();
    return {
        apply,
        reload,
        destroy() {
            destroyed = true;
        },
    };
}
