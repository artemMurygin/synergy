/** Разделы «Программы» и «Курсы»: таблица записей на Tabulator и раскрытая строка. Вёрстка по макетам `Wh1YI`, `muIkf`, `Cs6Nf`, `UyYeX`. */
import { flexWidths, formatEdited, formatPriceRange, recordColumns, textOrDash } from './columns.js';
import { toRecordCommand } from './commands.js';
import { confirmDeleteRecord, openCreateRecord, promptFields } from './dialogs.js';
import { button, icon, make, markInvalid, plural, searchField } from './dom.js';
import { runEdit } from './edit-flow.js';

const PAGE_SIZE = 50;
const LEVEL_MAX_WIDTH = 290;
const ORGANISATION_MAX_WIDTH = 320;
const CELL_PADDING_X = 16;
const CELL_FONT = '13px Raleway';
const TABLE_BORDERS = 2;

/** Ширина колонки под самую длинную подпись (шрифт ячейки), в пределах `[min, max]`: короче - перенос. */
async function fitTextWidth(labels, min, max) {
    try {
        await document.fonts.load(CELL_FONT);
    } catch {
        return min;
    }
    const context = document.createElement('canvas').getContext('2d');
    if (!context) return min;
    context.font = CELL_FONT;
    const widest = Math.max(0, ...labels.map((label) => context.measureText(String(label ?? '')).width));
    return Math.min(max, Math.max(min, Math.ceil(widest) + CELL_PADDING_X + 2));
}
const INFO_MAX = 50000;
const DASH = '—';

const TARIFFS = { default: 'Стандарт', basic: 'Базовый', optima: 'Оптима', premium: 'Премиум' };
const PRICE_KIND_LABELS = { full: 'Полная', installment: 'Рассрочка', lump_sum: 'Единовременно' };
const EXAM_KIND_LABELS = {
    required: 'Обязательные',
    choice: 'По выбору',
    all: 'Все предметы',
    audition: 'Творческое',
};
const SECTION_LABELS = {
    about: 'О программе',
    teachers: 'Преподаватели',
    disciplines: 'Дисциплины',
    practice: 'Практика',
    careers: 'Карьера',
    alumni: 'Выпускники',
    studyProcess: 'Процесс обучения',
    graduation: 'Итоговая аттестация',
    teachingCareer: 'Педагогическая карьера',
    advantages: 'Преимущества',
    extra: 'Дополнительно',
    facilities: 'Инфраструктура',
    freshmanKit: 'Набор первокурсника',
    academicDegree: 'Учёная степень',
    goals: 'Цели',
    audience: 'Аудитория',
    admissionDocuments: 'Документы для поступления',
    faq: 'Вопросы и ответы',
};
const SECTIONS = {
    program: ['about', 'disciplines', 'careers', 'teachers', 'practice', 'advantages', 'studyProcess', 'alumni', 'graduation', 'teachingCareer', 'extra', 'facilities', 'freshmanKit', 'academicDegree', 'goals'],
    course: ['about', 'disciplines', 'advantages', 'studyProcess', 'audience', 'practice', 'teachers', 'goals', 'alumni', 'admissionDocuments', 'faq'],
};
const VISIBLE_SECTIONS = 7;

const FIELD_ROWS = {
    program: [
        [
            { key: 'specialization', label: 'Специализация', width: 352 },
            { key: 'direction', label: 'Направление', width: 352 },
            { key: 'profile', label: 'Профиль', width: 352 },
            { key: 'directionCode', label: 'Код направления', width: 160 },
        ],
        [
            { key: 'level', label: 'Уровень', width: 200, select: 'level' },
            { key: 'organisationId', label: 'Организация', width: 280, select: 'organisation' },
            { key: 'faculty', label: 'Факультет', width: 220 },
            { key: 'governmentSupport', label: 'Господдержка', width: 150, bool: true },
            { key: 'notes', label: 'Заметки', width: null },
        ],
        [
            { key: 'qualificationDiploma', label: 'Диплом', width: 200 },
            { key: 'presentation', label: 'Презентация', width: null },
            { key: 'curriculum', label: 'Учебный план', width: null },
        ],
    ],
    course: [
        [
            { key: 'name', label: 'Название', width: null },
            { key: 'direction', label: 'Направление', width: null },
            { key: 'document', label: 'Документ', width: null },
        ],
        [
            { key: 'courseKind', label: 'Вид курса', width: 200, select: 'courseKind' },
            { key: 'organisationId', label: 'Организация', width: 280, select: 'organisation' },
            { key: 'notes', label: 'Заметки', width: null },
        ],
        [
            { key: 'presentation', label: 'Презентация', width: null },
            { key: 'curriculum', label: 'Учебный план', width: null },
        ],
    ],
};

/** Колонки вложенной таблицы вариантов: `width: null` - тянется. */
const OFFER_COLUMNS = {
    program: [
        { id: 'format', label: 'Форма обучения', width: 170, kind: 'select', source: 'format' },
        { id: 'base', label: 'Основа поступления', width: 150, kind: 'select', source: 'base' },
        { id: 'duration', label: 'Срок', width: 130, kind: 'text' },
        { id: 'p1', label: '1-й год, ₽', width: 130, kind: 'price', price: { kind: 'standard', period: 'first_year' } },
        { id: 'p2', label: 'Следующие, ₽', width: 130, kind: 'price', price: { kind: 'standard', period: 'next_years' } },
        { id: 'p3', label: 'С гарантией, ₽', width: 130, kind: 'price', price: { kind: 'job_guarantee', period: 'first_year' } },
        { id: 'notes', label: 'Заметки', width: null, kind: 'text' },
    ],
    course: [
        { id: 'format', label: 'Форма обучения', width: 170, kind: 'select', source: 'format' },
        { id: 'tariff', label: 'Тариф', width: 150, kind: 'select', source: 'tariff' },
        { id: 'duration', label: 'Срок', width: 130, kind: 'text' },
        { id: 'hours', label: 'Часов', width: 80, kind: 'number' },
        { id: 'p1', label: 'Полная, ₽', width: 110, kind: 'price', price: { kind: 'full' } },
        { id: 'p2', label: 'Рассрочка, ₽', width: 110, kind: 'price', price: { kind: 'installment' } },
        { id: 'p3', label: 'Единовременно, ₽', width: 130, kind: 'price', price: { kind: 'lump_sum' } },
        { id: 'notes', label: 'Заметки', width: null, kind: 'text' },
    ],
};

const OFFER_FIELD = { format: 'studyFormat', base: 'admissionBase', tariff: 'tariff', duration: 'duration', hours: 'hours', notes: 'notes' };

function sized(node, width) {
    if (width === null) node.classList.add('rd-fill');
    else node.style.width = `${width}px`;
    return node;
}

function firstError(fieldErrors) {
    const values = Object.values(fieldErrors ?? {});
    return values.length > 0 ? String(values[0]) : null;
}

/** Ячейка в правке: клик - поле ввода, Enter сохраняет, Esc отменяет. `commit(value)` -> `true` | `false` | `{ error }`. */
function editable({ display, value, type = 'text', options, commit, placeholder = DASH, className = '', multiline = false }) {
    const host = make('div', `rd-edit ${className}`.trim());
    const show = (invalid) => {
        const label = display === null || display === undefined || display === '' ? placeholder : display;
        const trigger = make('button', 'rd-edit-btn', label);
        if (label === placeholder) trigger.classList.add('rd-empty');
        trigger.type = 'button';
        if (invalid) {
            trigger.classList.add('rd-invalid');
            trigger.title = invalid;
        }
        trigger.addEventListener('click', () => open());
        host.replaceChildren(trigger);
    };
    const open = (invalid) => {
        let input;
        if (options) {
            input = make('select', 'rt-input rd-input');
            input.append(new Option('Не выбрано', ''));
            for (const item of options) input.append(new Option(item.label, item.value));
            input.value = value ?? '';
        } else if (multiline) {
            input = make('textarea', 'rt-input rd-input rd-input-multiline');
            input.rows = 1;
            input.value = value === null || value === undefined ? '' : String(value);
        } else {
            input = make('input', 'rt-input rd-input');
            input.type = 'text';
            if (type === 'number') input.inputMode = 'decimal';
            input.value = value === null || value === undefined ? '' : String(value);
        }
        markInvalid(input, invalid ?? null);
        let done = false;
        const finish = async (save) => {
            if (done) return;
            done = true;
            const next = input.value;
            const same = next === (value === null || value === undefined ? '' : String(value));
            if (!save || same) return show();
            input.disabled = true;
            const result = await commit(next);
            if (result === true) return;
            if (result && typeof result === 'object' && result.error) {
                done = false;
                open(result.error);
                return;
            }
            show();
        };
        input.addEventListener('keydown', (event) => {
            if (event.key === 'Enter') {
                event.preventDefault();
                void finish(true);
            } else if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                void finish(false);
            }
        });
        input.addEventListener(options ? 'change' : 'blur', () => void finish(true));
        host.replaceChildren(input);
        if (multiline) {
            const fit = () => {
                input.style.height = 'auto';
                input.style.height = `${input.scrollHeight + 2}px`;
            };
            input.addEventListener('input', fit);
            fit();
        }
        input.focus();
        if (!options) input.select();
    };
    show();
    return host;
}

export async function mountRecordsGrid(host, { kind, api, dictionaries, ui, toolbar }) {
    const columns = recordColumns(kind);
    const lookups = {
        level: new Map((dictionaries?.dictionaries?.programLevels ?? []).map((e) => [e.code, e.name])),
        courseKind: new Map((dictionaries?.dictionaries?.courseKinds ?? []).map((e) => [e.code, e.name])),
        format: new Map((dictionaries?.dictionaries?.studyFormats ?? []).map((e) => [e.code, e.name])),
        base: new Map((dictionaries?.dictionaries?.admissionBases ?? []).map((e) => [e.code, e.name])),
        organisation: new Map((dictionaries?.organisations ?? []).map((o) => [o.id, o.name])),
        tariff: new Map(Object.entries(TARIFFS)),
    };
    const optionsOf = (name) => [...lookups[name]].map(([value, label]) => ({ value, label }));
    const levelLookup = kind === 'program' ? lookups.level : lookups.courseKind;

    const filters = { q: '', level: '', courseKind: '', organisation: '', studyFormat: '' };
    let sort = 'source_id';
    let total = 0;
    let destroyed = false;
    let table = null;
    const open = new Map();

    // ---- Тулбар ----------------------------------------------------------------------------

    function filterChip(label, name, entries) {
        const chip = make('label', 'rt-chip rt-filter');
        const select = make('select', 'rt-filter-select');
        select.setAttribute('aria-label', `Фильтр: ${label}`);
        select.append(new Option(`${label}: все`, ''));
        for (const [value, text] of entries) select.append(new Option(text, value));
        select.addEventListener('change', () => {
            filters[name] = select.value;
            reload();
        });
        chip.append(select, icon('chevron-down'));
        return chip;
    }

    let searchTimer = null;
    const search = searchField(kind === 'program' ? 'Поиск по названию, ID, направлению' : 'Поиск по названию, ID', (value) => {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(() => {
            filters.q = value.trim();
            reload();
        }, 300);
    });
    toolbar.append(
        search,
        kind === 'program'
            ? filterChip('Уровень', 'level', lookups.level)
            : filterChip('Вид курса', 'courseKind', lookups.courseKind),
        filterChip('Организация', 'organisation', lookups.organisation),
        filterChip('Форма обучения', 'studyFormat', lookups.format),
        make('div', 'rt-spacer'),
        button(kind === 'program' ? 'Новая программа' : 'Новый курс', { iconName: 'plus', onClick: () => void create() }),
    );

    // ---- Данные таблицы --------------------------------------------------------------------

    function rowFromRecord(record) {
        const prices = record.offers.flatMap((offer) => offer.prices.map((price) => price.amount));
        const f = record.fields;
        const title =
            record.kind === 'program'
                ? (f.specialization || '').trim() || (f.direction || '').trim() || record.sourceId
                : f.name || record.sourceId;
        const subtitle = ((record.kind === 'program' ? f.profile : f.direction) || '').trim() || null;
        return {
            sourceId: record.sourceId,
            title,
            subtitle,
            organisation: lookups.organisation.get(f.organisationId) ?? null,
            levelOrKind: (record.kind === 'program' ? f.level : f.courseKind) ?? null,
            offersCount: record.offers.length,
            minPrice: prices.length > 0 ? Math.min(...prices) : null,
            maxPrice: prices.length > 0 ? Math.max(...prices) : null,
            updatedAt: record.updatedAt,
            updatedBy: record.updatedBy,
            version: record.version,
        };
    }

    async function fetchPage(_url, _config, params) {
        const sorter = params.sort?.[0];
        const mapped = sorter ? columns.find((c) => c.id === sorter.field)?.sort : undefined;
        if (mapped) sort = mapped;
        const query = { kind, sort, page: params.page ?? 1, pageSize: PAGE_SIZE };
        for (const [key, value] of Object.entries(filters)) {
            if (value !== '' && (key !== 'level' || kind === 'program') && (key !== 'courseKind' || kind === 'course')) query[key] = value;
        }
        try {
            const result = await api.listRecords(query);
            total = result.total;
            ui.setCount(kind === 'program' ? 'programs' : 'courses', total);
            return { last_page: Math.max(1, Math.ceil(result.total / PAGE_SIZE)), data: result.items };
        } catch (error) {
            ui.handleError(error);
            return { last_page: 1, data: [] };
        }
    }

    function reload() {
        if (table) void table.setPage(1);
    }

    // ---- Ячейки списка ---------------------------------------------------------------------

    function formatCell(id) {
        return (cell) => {
            const row = cell.getData();
            switch (id) {
                case 'expand': {
                    const wrap = make('span', 'rt-chevron');
                    wrap.append(icon(open.has(row.sourceId) ? 'chevron-down' : 'chevron-right'));
                    return wrap;
                }
                case 'id':
                    return make('span', 'rt-code-muted', row.sourceId);
                case 'title': {
                    const box = make('div', 'rt-title-box');
                    box.append(make('span', 'rt-title', row.title));
                    if (row.subtitle) box.append(make('span', 'rt-subtitle', kind === 'program' ? `Профиль: ${row.subtitle}` : row.subtitle));
                    return box;
                }
                case 'level':
                    return make('span', undefined, textOrDash(levelLookup.get(row.levelOrKind) ?? row.levelOrKind));
                case 'organisation':
                    return make('span', undefined, textOrDash(row.organisation));
                case 'offers':
                    return make('span', 'rt-num', String(row.offersCount));
                case 'price':
                    return make('span', 'rt-price', formatPriceRange(row.minPrice, row.maxPrice));
                default: {
                    const mark = formatEdited({ updatedBy: row.updatedBy, updatedAt: row.updatedAt });
                    if (!mark.edited) return make('span', 'rt-dash', DASH);
                    const box = make('div', 'rt-edited');
                    const line = make('div', 'rt-edited-line');
                    line.append(make('span', 'rt-dot'), make('span', undefined, mark.by));
                    box.append(line, make('span', 'rt-edited-time', mark.at));
                    return box;
                }
            }
        };
    }

    const tableHost = make('div', 'rd-table');
    host.append(tableHost);
    const levelColumn = columns.find((column) => column.id === 'level');
    const organisationColumn = columns.find((column) => column.id === 'organisation');
    const levelWidth = await fitTextWidth([...levelLookup.values(), levelColumn.title], levelColumn.width, LEVEL_MAX_WIDTH);
    const organisationWidth = await fitTextWidth(
        [...lookups.organisation.values(), organisationColumn.title],
        organisationColumn.width,
        ORGANISATION_MAX_WIDTH,
    );
    const fixedWidth = columns
        .filter((column) => !['title', 'level', 'organisation'].includes(column.id))
        .reduce((sum, column) => sum + column.width, 0);
    const layoutWidths = () =>
        flexWidths(tableHost.clientWidth - TABLE_BORDERS - fixedWidth, {
            level: [levelColumn.width, levelWidth],
            organisation: [organisationColumn.width, organisationWidth],
        });
    const widths = layoutWidths();

    const tabulatorColumns = columns.map((column) => {
        const def = {
            title: column.title,
            field: column.id,
            formatter: formatCell(column.id),
            headerSort: Boolean(column.sort),
            headerSortStartingDir: 'asc',
            hozAlign: column.align,
            headerHozAlign: column.align,
            resizable: false,
            cssClass: column.id === 'expand' ? 'rd-col-expand' : undefined,
        };
        def.width = widths[column.id] ?? column.width;
        return def;
    });

    // eslint-disable-next-line no-undef
    table = new Tabulator(tableHost, {
        index: 'sourceId',
        layout: 'fitData',
        renderVertical: 'basic',
        columns: tabulatorColumns,
        ajaxURL: '/catalog/editor/records',
        ajaxRequestFunc: fetchPage,
        sortMode: 'remote',
        pagination: true,
        paginationMode: 'remote',
        paginationSize: PAGE_SIZE,
        paginationCounter: (size, first, page, rows) => {
            if (total === 0) return 'Записей нет';
            const from = (page - 1) * size + 1;
            return `Показано ${from}–${Math.min(page * size, total)} из ${total}`;
        },
        placeholder: 'Ничего не найдено.',
        headerSortTristate: false,
        paginationButtonCount: 3,
        locale: 'ru',
        langs: { ru: { pagination: { first: '«', first_title: 'Первая страница', prev: '‹', prev_title: 'Назад', next: '›', next_title: 'Вперёд', last: '»', last_title: 'Последняя страница' } } },
    });

    let resizeFrame = 0;
    const resizeObserver = new ResizeObserver(() => {
        cancelAnimationFrame(resizeFrame);
        resizeFrame = requestAnimationFrame(() => {
            if (destroyed) return;
            for (const [id, width] of Object.entries(layoutWidths())) {
                const column = table.getColumn(id);
                if (column && Math.round(column.getWidth()) !== width) column.setWidth(width);
            }
        });
    });
    table.on('tableBuilt', () => resizeObserver.observe(tableHost));

    table.on('rowClick', (event, row) => {
        if (event.target.closest('.rd-detail')) return;
        toggle(row);
    });

    // ---- Раскрытая строка ------------------------------------------------------------------

    function toggle(row) {
        const id = row.getData().sourceId;
        const existing = open.get(id);
        if (existing) {
            existing.destroy();
            open.delete(id);
        } else {
            const detail = mountDetail(row);
            open.set(id, detail);
            row.getElement().append(detail.element);
        }
        const element = row.getElement();
        element.classList.toggle('rt-row-open', open.has(id));
        element.style.height = open.has(id) ? 'auto' : '';
        element.querySelector('.rt-chevron')?.replaceChildren(icon(open.has(id) ? 'chevron-down' : 'chevron-right'));
        if (open.has(id)) element.append(open.get(id).element);
    }

    function applyEntityResponse(entity) {
        if (!entity || typeof entity.sourceId !== 'string') return;
        const rowData = rowFromRecord(entity);
        const row = table.getRow(entity.sourceId);
        if (row) {
            const element = row.getElement();
            const detail = open.get(entity.sourceId);
            row.update(rowData);
            if (detail && element) element.append(detail.element);
        }
        open.get(entity.sourceId)?.setRecord(entity);
    }

    function mountDetail(row) {
        const sourceId = row.getData().sourceId;
        const element = make('div', 'rd-detail');
        let record = null;
        let tab = 'fields';
        let hint = { text: null, error: false };
        let draft = {};
        let moreSections = false;
        let gone = false;

        const content = make('div', 'rd-content');
        element.append(content);
        element.addEventListener('click', (event) => event.stopPropagation());

        async function refresh() {
            try {
                record = await api.getRecord(sourceId);
                if (!gone) render();
            } catch (error) {
                ui.handleError(error);
            }
        }

        function setRecord(next) {
            record = next;
            render();
        }

        async function save(edit, onError) {
            let fieldErrors = null;
            const saved = await runEdit({
                ui,
                work: async () => (await api.send(toRecordCommand({ sourceId, version: record.version, ...edit }))) ?? { removed: true },
                onEntity: applyEntityResponse,
                reload: refresh,
                onFieldErrors: (errors) => {
                    fieldErrors = errors;
                },
            });
            if (saved && saved.removed) return true;
            if (saved) {
                hint = { text: null, error: false };
                applyEntityResponse(saved);
                return true;
            }
            const message = firstError(fieldErrors);
            if (message) {
                hint = { text: `${message}. Ячейка не сохранена.`, error: true };
                onError?.(message);
                return { error: message };
            }
            return false;
        }

        const withHint = async (edit) => {
            const result = await save(edit);
            if (result && result.error) refreshHint();
            return result;
        };

        const hintNode = make('div', 'rd-hint');
        function refreshHint() {
            hintNode.className = hint.error ? 'rd-hint rd-hint-error' : 'rd-hint';
            hintNode.replaceChildren(
                icon(hint.error ? 'circle-alert' : 'info'),
                make('span', undefined, hint.text ?? 'Enter сохраняет ячейку, Esc отменяет. Сохранение сразу обновляет поиск в чате.'),
            );
        }

        function head(title, action) {
            const line = make('div', 'rd-head');
            line.append(make('h3', 'rd-title', title));
            if (action) line.append(action);
            return line;
        }

        function textOf(value) {
            return value === null || value === undefined ? '' : String(value);
        }

        function fieldBox(def) {
            const value = record.fields[def.key];
            const box = make('div', 'rd-field');
            box.style.flex = def.width === null ? '1 1 0' : `0 1 ${def.width}px`;
            box.append(make('span', 'rt-field-label', def.label));
            if (def.bool) {
                const row = make('button', 'rd-switch-row');
                row.type = 'button';
                const track = make('span', value ? 'rd-switch rd-switch-on' : 'rd-switch');
                track.append(make('span', 'rd-switch-knob'));
                row.append(track, make('span', undefined, value ? 'Да' : 'Нет'));
                row.setAttribute('role', 'switch');
                row.setAttribute('aria-checked', String(Boolean(value)));
                row.addEventListener('click', () => void withHint({ kind: 'field', field: def.key, value: !value }));
                box.append(row);
                return box;
            }
            const options = def.select ? optionsOf(def.select) : undefined;
            const shown = def.select ? (lookups[def.select].get(value) ?? value) : value;
            box.append(
                editable({
                    display: shown,
                    value: textOf(value),
                    options,
                    className: 'rd-box',
                    multiline: !options,
                    commit: (next) => withHint({ kind: 'field', field: def.key, value: next.trim() === '' ? null : next.trim() }),
                }),
            );
            return box;
        }

        function fieldsBlock() {
            const block = make('section', 'rd-section');
            block.append(head(record.kind === 'program' ? 'Поля программы' : 'Поля курса'));
            for (const defs of FIELD_ROWS[record.kind]) {
                const row = make('div', 'rd-row');
                for (const def of defs) row.append(fieldBox(def));
                block.append(row);
            }
            return block;
        }

        function priceOf(offer, spec) {
            return offer.prices.find((p) => p.kind === spec.price.kind && (spec.price.period === undefined || p.period === spec.price.period));
        }

        function offerCell(offer, column) {
            const node = sized(make('div', 'rd-cell'), column.width);
            if (column.kind === 'price') {
                const price = priceOf(offer, column);
                node.append(
                    editable({
                        display: price ? formatPriceNumber(price.amount) : null,
                        value: price ? price.amount : '',
                        placeholder: '+ цена',
                        className: 'rd-num',
                        commit: async (next) => {
                            const text = next.trim();
                            if (price && text === '') return withHint({ kind: 'price-remove', offerId: offer.id, priceId: price.id });
                            if (!price && text === '') return false;
                            if (price) return withHint({ kind: 'price', offerId: offer.id, priceId: price.id, field: 'amount', value: text });
                            return withHint({ kind: 'price-add', offerId: offer.id, changes: { ...column.price, amount: text } });
                        },
                    }),
                );
                return node;
            }
            const field = OFFER_FIELD[column.id];
            const raw = offer[field];
            const source = column.source;
            node.append(
                editable({
                    display: source ? (lookups[source].get(raw) ?? raw) : column.kind === 'number' ? raw : raw,
                    value: textOf(raw),
                    options: source ? optionsOf(source) : undefined,
                    type: column.kind === 'number' ? 'number' : 'text',
                    className: column.id === 'notes' ? 'rd-muted' : '',
                    multiline: !source && column.kind === 'text',
                    commit: (next) => withHint({ kind: 'offer', offerId: offer.id, field, value: next.trim() === '' ? null : next.trim() }),
                }),
            );
            return node;
        }

        function formatPriceNumber(amount) {
            return formatPriceRange(amount, amount).replace(/ ₽$/, '');
        }

        function removeButton(label, onClick) {
            const wrap = sized(make('div', 'rd-cell rd-cell-actions'), 32);
            const trash = make('button', 'rt-icon-btn');
            trash.type = 'button';
            trash.setAttribute('aria-label', label);
            trash.title = label;
            trash.append(icon('trash-2'));
            trash.addEventListener('click', onClick);
            wrap.append(trash);
            return wrap;
        }

        function offersBlock() {
            const block = make('section', 'rd-section');
            const defs = OFFER_COLUMNS[record.kind];
            block.append(
                head(
                    'Варианты обучения и цены',
                    button('Добавить вариант', {
                        variant: 'chip',
                        iconName: 'plus',
                        onClick: () => {
                            const first = [...lookups.format.keys()][0];
                            void withHint({ kind: 'offer-add', changes: { studyFormat: first ?? null } });
                        },
                    }),
                ),
            );
            const wrap = make('div', 'rd-grid');
            const header = make('div', 'rd-grid-head');
            for (const column of defs) header.append(sized(make('div', column.kind === 'price' || column.kind === 'number' ? 'rd-cell rd-end' : 'rd-cell', column.label), column.width));
            header.append(sized(make('div', 'rd-cell'), 32));
            wrap.append(header);
            if (record.offers.length === 0) wrap.append(make('div', 'rd-empty', 'Вариантов обучения пока нет.'));
            for (const offer of record.offers) {
                const row = make('div', 'rd-grid-row');
                for (const column of defs) row.append(offerCell(offer, column));
                row.append(
                    removeButton('Удалить вариант', async () => {
                        const ok = await confirmOffer(offer);
                        if (ok) void withHint({ kind: 'offer-remove', offerId: offer.id });
                    }),
                );
                wrap.append(row);
            }
            block.append(wrap, hintNode);
            refreshHint();
            return block;
        }

        async function confirmOffer(offer) {
            const { confirm } = await import('./dialogs.js');
            const name = lookups.format.get(offer.studyFormat) ?? 'вариант';
            return confirm({
                title: 'Удалить вариант обучения?',
                text: `«${name}» и все его цены (${offer.prices.length}) будут удалены. Это действие нельзя отменить.`,
                confirmLabel: 'Удалить',
                danger: true,
            });
        }

        function examsBlock() {
            const block = make('section', 'rd-section');
            block.append(
                head(
                    'Вступительные испытания',
                    button('Добавить испытание', {
                        variant: 'chip',
                        iconName: 'plus',
                        onClick: async () => {
                            const values = await promptFields({
                                title: 'Новое испытание',
                                text: 'Основу поступления и вид можно изменить в строке после создания.',
                                fields: [{ key: 'text', label: 'Текст испытания', required: true }],
                            });
                            if (values) void withHint({ kind: 'exam-add', changes: { kind: 'required', text: values.text.trim() } });
                        },
                    }),
                ),
            );
            const wrap = make('div', 'rd-grid');
            if (record.exams.length === 0) wrap.append(make('div', 'rd-empty', 'Испытаний нет.'));
            for (const exam of record.exams) {
                const row = make('div', 'rd-grid-row');
                const base = sized(make('div', 'rd-cell'), 170);
                base.append(
                    editable({
                        display: lookups.base.get(exam.admissionBase) ?? exam.admissionBase,
                        value: textOf(exam.admissionBase),
                        options: optionsOf('base'),
                        commit: (next) => withHint({ kind: 'exam', examId: exam.id, field: 'admissionBase', value: next === '' ? null : next }),
                    }),
                );
                const kindCell = sized(make('div', 'rd-cell'), 150);
                kindCell.append(
                    editable({
                        display: EXAM_KIND_LABELS[exam.kind] ?? exam.kind,
                        value: exam.kind,
                        options: Object.entries(EXAM_KIND_LABELS).map(([value, label]) => ({ value, label })),
                        className: 'rd-badge',
                        commit: (next) => (next === '' ? false : withHint({ kind: 'exam', examId: exam.id, field: 'kind', value: next })),
                    }),
                );
                const text = sized(make('div', 'rd-cell'), null);
                text.append(
                    editable({
                        display: exam.text,
                        value: exam.text,
                        commit: (next) => (next.trim() === '' ? false : withHint({ kind: 'exam', examId: exam.id, field: 'text', value: next.trim() })),
                    }),
                );
                row.append(
                    base,
                    kindCell,
                    text,
                    removeButton('Удалить испытание', () => void withHint({ kind: 'exam-remove', examId: exam.id })),
                );
                wrap.append(row);
            }
            block.append(wrap);
            return block;
        }

        function descriptionBlock() {
            const sectionIds = SECTIONS[record.kind];
            const current = (id) => record.info?.[id] ?? '';
            const value = (id) => (id in draft ? draft[id] : current(id));
            const dirty = () => Object.keys(draft).some((id) => draft[id] !== current(id));
            const block = make('section', 'rd-section rd-description');

            const hintLine = make('div', 'rd-desc-hint');
            hintLine.append(make('h3', 'rd-title', record.kind === 'program' ? 'Описание программы' : 'Описание курса'));
            hintLine.append(make('span', 'rd-muted', `Тексты входят в поисковый документ: агент отвечает по ним на вопросы о ${record.kind === 'program' ? 'программе' : 'курсе'}.`));
            const unsaved = make('span', 'rd-unsaved', 'Есть несохранённые изменения');
            const cancel = button('Отменить', { variant: 'chip', onClick: () => { draft = {}; render(); } });
            const saveBtn = button('Сохранить описание', { variant: 'primary', onClick: () => void saveDescription() });
            const actions = make('div', 'rd-desc-actions');
            actions.append(unsaved, cancel, saveBtn);
            const top = make('div', 'rd-head');
            top.append(hintLine, actions);
            block.append(top);

            const syncActions = () => {
                const changed = dirty();
                unsaved.hidden = !changed;
                cancel.disabled = !changed;
                saveBtn.disabled = !changed;
            };

            function area(id, full) {
                const wrap = make('div', full ? 'rd-area rd-area-full' : 'rd-area');
                const label = make('div', 'rd-area-label');
                const counter = make('span', 'rd-counter');
                label.append(make('span', undefined, SECTION_LABELS[id] ?? id), counter);
                const text = make('textarea', 'rt-input rt-textarea rd-textarea');
                text.value = value(id);
                text.setAttribute('aria-label', SECTION_LABELS[id] ?? id);
                text.maxLength = INFO_MAX;
                const count = () => {
                    counter.textContent = `${text.value.length} / ${INFO_MAX.toLocaleString('ru-RU').replace(/ /g, ' ')}`;
                };
                count();
                text.addEventListener('input', () => {
                    draft[id] = text.value;
                    count();
                    syncActions();
                });
                wrap.append(label, text);
                return wrap;
            }

            const shown = moreSections ? sectionIds : sectionIds.slice(0, VISIBLE_SECTIONS);
            block.append(area(shown[0], true));
            const grid = make('div', 'rd-areas');
            for (const id of shown.slice(1)) grid.append(area(id, false));
            block.append(grid);
            if (sectionIds.length > VISIBLE_SECTIONS) {
                const rest = sectionIds.slice(VISIBLE_SECTIONS);
                const more = make('button', 'rd-more');
                more.type = 'button';
                more.append(
                    icon(moreSections ? 'chevron-down' : 'chevron-right'),
                    make('span', undefined, moreSections ? 'Скрыть разделы' : `Ещё ${rest.length} ${plural(rest.length, ['раздел', 'раздела', 'разделов'])}: ${rest.map((id) => (SECTION_LABELS[id] ?? id).toLowerCase()).join(', ')}`),
                );
                more.addEventListener('click', () => {
                    moreSections = !moreSections;
                    render();
                });
                block.append(more);
            }
            syncActions();

            async function saveDescription() {
                const info = {};
                for (const id of Object.keys(draft)) {
                    if (draft[id] !== current(id)) info[id] = draft[id].trim() === '' ? null : draft[id];
                }
                const saved = await runEdit({
                    ui,
                    work: () => api.patchRecord(sourceId, { version: record.version, info }),
                    onEntity: applyEntityResponse,
                    reload: refresh,
                });
                if (saved) {
                    draft = {};
                    applyEntityResponse(saved);
                }
            }
            return block;
        }

        async function removeRecord() {
            const title = row.getData().title;
            const ok = await confirmDeleteRecord({ ...record, title });
            if (!ok) return;
            const done = await runEdit({
                ui,
                work: async () => {
                    await api.send(toRecordCommand({ kind: 'record-remove', sourceId, version: record.version }));
                    return true;
                },
                onEntity: applyEntityResponse,
                reload: refresh,
            });
            if (done) {
                open.get(sourceId)?.destroy();
                open.delete(sourceId);
                void table.setPage(1);
            }
        }

        function tabs() {
            const bar = make('div', 'rd-tabs');
            const group = make('div', 'rd-tab-group');
            for (const [id, label] of [['fields', 'Поля и цены'], ['description', 'Описание']]) {
                const node = make('button', id === tab ? 'rd-tab rd-tab-on' : 'rd-tab', label);
                node.type = 'button';
                node.setAttribute('role', 'tab');
                node.setAttribute('aria-selected', String(id === tab));
                node.addEventListener('click', () => {
                    tab = id;
                    render();
                });
                group.append(node);
            }
            const del = make('button', 'rd-delete');
            del.type = 'button';
            del.append(icon('trash-2'), make('span', undefined, record.kind === 'program' ? 'Удалить программу' : 'Удалить курс'));
            del.addEventListener('click', () => void removeRecord());
            bar.append(group, del);
            return bar;
        }

        function render() {
            if (!record) {
                content.replaceChildren(make('div', 'rd-empty', 'Загружаем запись…'));
                return;
            }
            const blocks = [tabs()];
            if (tab === 'fields') {
                blocks.push(fieldsBlock(), offersBlock());
                if (record.kind === 'program') blocks.push(examsBlock());
            } else {
                blocks.push(descriptionBlock());
            }
            content.replaceChildren(...blocks);
        }

        render();
        void refresh();
        return {
            element,
            setRecord,
            destroy() {
                gone = true;
                element.remove();
            },
        };
    }

    // ---- Создание --------------------------------------------------------------------------

    async function create() {
        const body = await openCreateRecord(kind, { dictionaries });
        if (!body) return;
        const saved = await runEdit({ ui, work: () => api.createRecord(body) });
        if (saved) {
            await table.setPage(1);
            const row = table.getRow(saved.sourceId);
            if (row && !open.has(saved.sourceId)) toggle(row);
            else if (!row) ui.toast(`Создано: ${saved.sourceId}`, ['Запись найдёте по ID в поиске.']);
        }
    }

    return {
        applyEntityResponse,
        reload,
        destroy() {
            destroyed = true;
            resizeObserver.disconnect();
            clearTimeout(searchTimer);
            for (const detail of open.values()) detail.destroy();
            open.clear();
            table?.destroy();
        },
        get destroyed() {
            return destroyed;
        },
    };
}
