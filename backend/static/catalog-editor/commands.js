/** Правка ячейки или поля -> команда API `{ method, path, body }` с текущей версией сущности. */

const seg = (value) => encodeURIComponent(String(value));
const withVersion = (path, version) => `${path}?version=${encodeURIComponent(String(version))}`;

/** Число из текста («98 000,50»); пустая строка - null; нечисло остаётся как есть для 400 сервера. */
function toNumber(value) {
    if (typeof value !== 'string') return value;
    const trimmed = value.trim();
    if (trimmed === '') return null;
    const parsed = Number(trimmed.replace(/[\s ]/g, '').replace(',', '.'));
    return Number.isFinite(parsed) ? parsed : value;
}

const NUMERIC = new Set(['hours', 'amount', 'price', 'sortOrder']);

function normalize(changes) {
    const result = {};
    for (const [key, value] of Object.entries(changes ?? {})) {
        result[key] = NUMERIC.has(key) ? toNumber(value) : value;
    }
    return result;
}

function single(edit) {
    return normalize({ [edit.field]: edit.value });
}

function record(sourceId) {
    return `/records/${seg(sourceId)}`;
}

export function toRecordCommand(edit) {
    const { sourceId, version } = edit;
    const base = record(sourceId);
    const offer = () => `${base}/offers/${seg(edit.offerId)}`;
    const price = () => `${offer()}/prices/${seg(edit.priceId)}`;
    const exam = () => `${base}/exams/${seg(edit.examId)}`;
    switch (edit.kind) {
        case 'field':
            return { method: 'PATCH', path: base, body: { version, ...single(edit) } };
        case 'info':
            return {
                method: 'PATCH',
                path: base,
                body: { version, info: { [edit.section]: edit.value } },
            };
        case 'record-remove':
            return { method: 'DELETE', path: withVersion(base, version) };
        case 'offer-add':
            return {
                method: 'POST',
                path: `${base}/offers`,
                body: { version, ...normalize(edit.changes) },
            };
        case 'offer':
            return { method: 'PATCH', path: offer(), body: { version, ...single(edit) } };
        case 'offer-remove':
            return { method: 'DELETE', path: withVersion(offer(), version) };
        case 'price-add':
            return {
                method: 'POST',
                path: `${offer()}/prices`,
                body: { version, ...normalize(edit.changes) },
            };
        case 'price':
            return { method: 'PATCH', path: price(), body: { version, ...single(edit) } };
        case 'price-remove':
            return { method: 'DELETE', path: withVersion(price(), version) };
        case 'exam-add':
            return {
                method: 'POST',
                path: `${base}/exams`,
                body: { version, ...normalize(edit.changes) },
            };
        case 'exam':
            return { method: 'PATCH', path: exam(), body: { version, ...single(edit) } };
        case 'exam-remove':
            return { method: 'DELETE', path: withVersion(exam(), version) };
        default:
            throw new Error(`Неизвестная правка записи: ${String(edit.kind)}`);
    }
}

function referencePath(edit) {
    switch (edit.entity) {
        case 'organisation':
            return '/organisations';
        case 'project':
            return '/qualification-projects';
        case 'dictionary':
            return `/dictionaries/${seg(edit.dictionary)}`;
        default:
            throw new Error(`Неизвестная сущность справочника: ${String(edit.entity)}`);
    }
}

export function toReferenceCommand(edit) {
    const collection = referencePath(edit);
    switch (edit.action) {
        case 'create':
            return { method: 'POST', path: collection, body: normalize(edit.changes) };
        case 'update':
            return {
                method: 'PATCH',
                path: `${collection}/${seg(edit.id)}`,
                body: { version: edit.version, ...single(edit) },
            };
        case 'delete':
            return {
                method: 'DELETE',
                path: withVersion(`${collection}/${seg(edit.id)}`, edit.version),
            };
        default:
            throw new Error(`Неизвестное действие: ${String(edit.action)}`);
    }
}
