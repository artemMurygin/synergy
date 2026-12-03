/** Диалоги редактора: подтверждение, ввод полей, подтверждение массовой правки (`/impact`). Только `textContent`. */
import { button, icon, make, plural } from './dom.js';
import { impactEntityOf, impactSummary, needsImpact } from './reference-model.js';

let openCount = 0;

/**
 * Каркас модального окна: оверлей, диалог 560 px, Esc и клик по фону - отмена.
 * Возвращает promise значения, переданного в `close`.
 */
function openDialog({ iconName, tone = 'warn', title, text, body, actions }) {
    return new Promise((resolve) => {
        const previousFocus = document.activeElement;
        const overlay = make('div', 'dlg-overlay');
        const dialog = make('div', 'dlg');
        dialog.setAttribute('role', 'dialog');
        dialog.setAttribute('aria-modal', 'true');
        const titleId = `dlg-title-${(openCount += 1)}`;
        dialog.setAttribute('aria-labelledby', titleId);

        const badge = make('span', `dlg-badge dlg-badge-${tone}`);
        badge.append(icon(iconName, 'dlg-badge-icon'));
        const head = make('div', 'dlg-head');
        const titleNode = make('h2', 'dlg-title', title);
        titleNode.id = titleId;
        head.append(titleNode);
        if (text) head.append(make('p', 'dlg-text', text));
        dialog.append(badge, head);
        if (body) dialog.append(body);

        let settled = false;
        const close = (value) => {
            if (settled) return;
            settled = true;
            document.removeEventListener('keydown', onKey, true);
            overlay.remove();
            if (previousFocus && typeof previousFocus.focus === 'function') previousFocus.focus();
            resolve(value);
        };
        const row = make('div', 'dlg-actions');
        const primary = actions({ close, dialog });
        row.append(...primary.nodes);
        dialog.append(row);

        function onKey(event) {
            if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                close(primary.cancelValue);
            }
        }
        document.addEventListener('keydown', onKey, true);
        overlay.addEventListener('mousedown', (event) => {
            if (event.target === overlay) close(primary.cancelValue);
        });
        overlay.append(dialog);
        document.body.append(overlay);
        (primary.focus ?? dialog).focus?.();
    });
}

function confirmActions({ confirmLabel, danger }) {
    return ({ close }) => {
        const cancel = button('Отмена', { variant: 'chip', onClick: () => close(false) });
        const ok = button(confirmLabel, { variant: 'primary', onClick: () => close(true) });
        if (danger) ok.classList.add('rt-btn-danger');
        return { nodes: [cancel, ok], cancelValue: false, focus: ok };
    };
}

/** Простое подтверждение (удаление и т. п.): `true` - подтверждено. */
export function confirm({ title, text, confirmLabel = 'Подтвердить', danger = false }) {
    return openDialog({
        iconName: danger ? 'trash-2' : 'triangle-alert',
        tone: danger ? 'danger' : 'warn',
        title,
        text,
        actions: confirmActions({ confirmLabel, danger }),
    });
}

/**
 * Диалог ввода полей: `fields` = `[{ key, label, value?, required? }]`.
 * Результат - объект значений или `null` при отмене.
 */
export function promptFields({ title, text, fields, confirmLabel = 'Создать' }) {
    const form = make('form', 'dlg-form');
    form.noValidate = true;
    const inputs = new Map();
    for (const field of fields) {
        const label = make('label', 'dlg-field');
        label.append(make('span', 'dlg-label', field.label));
        const input = make('input', 'dlg-input');
        input.type = 'text';
        input.value = field.value ?? '';
        inputs.set(field.key, input);
        label.append(input);
        form.append(label);
    }
    return openDialog({
        iconName: 'plus',
        tone: 'neutral',
        title,
        text,
        body: form,
        actions: ({ close }) => {
            const read = () => Object.fromEntries([...inputs].map(([key, input]) => [key, input.value]));
            const submit = () => {
                const missing = fields.filter((field) => field.required && inputs.get(field.key).value.trim() === '');
                for (const field of fields) {
                    inputs.get(field.key).classList.toggle('rt-invalid', missing.includes(field));
                }
                if (missing.length > 0) {
                    inputs.get(missing[0].key).focus();
                    return;
                }
                close(read());
            };
            form.addEventListener('submit', (event) => {
                event.preventDefault();
                submit();
            });
            const cancel = button('Отмена', { variant: 'chip', onClick: () => close(null) });
            const ok = button(confirmLabel, { variant: 'primary', onClick: submit });
            return { nodes: [cancel, ok], cancelValue: null, focus: inputs.values().next().value };
        },
    });
}

function statBox(value, label) {
    const box = make('div', 'dlg-stat');
    box.append(make('span', 'dlg-stat-value', String(value)), make('span', 'dlg-stat-label', label));
    return box;
}

/**
 * Подтверждение массовой правки: сколько программ и курсов затронет смена названия/порядка.
 * `impact` = `{ programs, courses }` из `GET /impact`; результат `true` - сохранять.
 */
export function confirmImpact(impact, { title, text, confirmLabel = 'Сохранить' } = {}) {
    const { programs, courses, total } = impactSummary(impact);
    const body = make('div', 'dlg-impact');
    const stats = make('div', 'dlg-stats');
    stats.append(statBox(programs, 'программ'), statBox(courses, 'курсов'));
    body.append(
        make('p', 'dlg-text dlg-lead', `Изменятся описания ${total} записей в поиске.`),
        stats,
        make(
            'p',
            'dlg-text',
            'Описания этих записей в поиске обновятся в течение пары минут. Векторный поиск подтянется после пересчёта эмбеддингов.',
        ),
    );
    return openDialog({
        iconName: 'refresh-cw',
        tone: 'warn',
        title: title ?? 'Изменить значение?',
        text,
        body,
        actions: confirmActions({ confirmLabel, danger: false }),
    });
}

/**
 * Перед правкой, меняющей описания в поиске, спрашивает `/impact` и подтверждение.
 * `edit` = `{ entity, dictionary?, id, field }`; для остальных правок сразу `true`.
 * Ошибка `/impact` пробрасывается: без числа затронутых записей сохранять нельзя.
 */
export async function confirmEditImpact(api, edit, copy) {
    if (!needsImpact(edit)) return true;
    const impact = await api.impact(impactEntityOf(edit), String(edit.id));
    return confirmImpact(impact, copy);
}

const CREATE_FIELDS = {
    program: {
        title: 'Новая программа',
        fields: [
            { key: 'direction', label: 'Направление', required: true },
            { key: 'specialization', label: 'Специализация', placeholder: 'Например, «Клиническая психология»' },
            { key: 'level', label: 'Уровень', select: 'programLevels', half: true },
            { key: 'organisationId', label: 'Организация', select: 'organisations', half: true },
        ],
    },
    course: {
        title: 'Новый курс',
        fields: [
            { key: 'name', label: 'Название', required: true },
            { key: 'direction', label: 'Направление' },
            { key: 'courseKind', label: 'Вид курса', select: 'courseKinds', half: true },
            { key: 'organisationId', label: 'Организация', select: 'organisations', half: true },
        ],
    },
};

function selectOptions(dictionaries, source) {
    if (source === 'organisations') return (dictionaries?.organisations ?? []).map((o) => ({ value: o.id, label: o.name }));
    const entries = dictionaries?.dictionaries?.[source] ?? [];
    return [...entries].sort((a, b) => a.sortOrder - b.sortOrder).map((e) => ({ value: e.code, label: e.name }));
}

/**
 * Диалог создания записи. `dictionaries` - ответ `GET /dictionaries` (уровни, виды курсов, организации).
 * Результат - тело `POST /records` (`{ kind, ...поля }`) или `null` при отмене.
 */
export function openCreateRecord(kind, { dictionaries } = {}) {
    const spec = CREATE_FIELDS[kind];
    if (!spec) throw new Error(`Неизвестный вид записи: ${String(kind)}`);
    const form = make('form', 'dlg-form');
    form.noValidate = true;
    const inputs = new Map();
    let pair = null;
    for (const field of spec.fields) {
        const label = make('label', 'dlg-field');
        label.append(make('span', 'dlg-label', field.required ? `${field.label} *` : field.label));
        let input;
        if (field.select) {
            input = make('select', 'dlg-input');
            input.append(new Option('Не выбрано', ''));
            for (const option of selectOptions(dictionaries, field.select)) input.append(new Option(option.label, option.value));
        } else {
            input = make('input', 'dlg-input');
            input.type = 'text';
            if (field.placeholder) input.placeholder = field.placeholder;
        }
        inputs.set(field.key, input);
        label.append(input);
        if (field.half) {
            if (!pair) {
                pair = make('div', 'dlg-pair');
                form.append(pair);
            }
            pair.append(label);
        } else {
            form.append(label);
        }
    }
    const note = make('div', 'dlg-note');
    note.append(icon('info'), make('span', undefined, `ID присвоится автоматически (${kind === 'program' ? 'ПРГ' : 'КРС'}-NNNN).`));
    form.append(note);
    return openDialog({
        iconName: 'plus',
        tone: 'neutral',
        title: spec.title,
        text: 'Варианты, цены и описание добавите после создания в раскрытой строке.',
        body: form,
        actions: ({ close }) => {
            const submit = () => {
                const missing = spec.fields.filter((f) => f.required && inputs.get(f.key).value.trim() === '');
                for (const field of spec.fields) inputs.get(field.key).classList.toggle('rt-invalid', missing.includes(field));
                if (missing.length > 0) {
                    inputs.get(missing[0].key).focus();
                    return;
                }
                const body = { kind };
                for (const [key, input] of inputs) if (input.value.trim() !== '') body[key] = input.value.trim();
                close(body);
            };
            form.addEventListener('submit', (event) => {
                event.preventDefault();
                submit();
            });
            const cancel = button('Отмена', { variant: 'chip', onClick: () => close(null) });
            const ok = button(kind === 'program' ? 'Создать программу' : 'Создать курс', { variant: 'primary', onClick: submit });
            return { nodes: [cancel, ok], cancelValue: null, focus: inputs.values().next().value };
        },
    });
}

/** Подтверждение удаления записи с перечнем того, что удалится вместе с ней. */
export function confirmDeleteRecord(record) {
    const offers = record.offers?.length ?? 0;
    const exams = record.exams?.length ?? 0;
    const parts = [`${offers} ${plural(offers, ['вариант обучения', 'варианта обучения', 'вариантов обучения'])} с ценами`];
    if (record.kind === 'program') {
        parts.push(`${exams} ${plural(exams, ['вступительное испытание', 'вступительных испытания', 'вступительных испытаний'])}`);
    }
    parts.push('описание');
    const subject = record.kind === 'program' ? 'Программа' : 'Курс';
    return confirm({
        title: `Удалить ${record.sourceId} «${record.title ?? ''}»?`,
        text: `Удалятся ${parts.join(', ')}. ${subject} пропадёт из поиска агента. Отменить удаление нельзя.`,
        confirmLabel: record.kind === 'program' ? 'Удалить программу' : 'Удалить курс',
        danger: true,
    });
}
