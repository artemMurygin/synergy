/** Клиент API редактора каталога (D9): Bearer, один повтор после refresh на 401. */

const BASE = '/catalog/editor';

export class ApiError extends Error {
    constructor(status, body) {
        const data = body && typeof body === 'object' ? body : {};
        super(typeof data.message === 'string' ? data.message : `HTTP ${status}`);
        this.name = 'ApiError';
        this.status = status;
        this.code = typeof data.code === 'string' ? data.code : null;
        this.fieldErrors =
            data.fieldErrors && typeof data.fieldErrors === 'object' ? data.fieldErrors : {};
        this.entity = data.current ?? data.entity ?? null;
        this.usageCount = typeof data.usageCount === 'number' ? data.usageCount : null;
    }
}

function query(params) {
    const parts = [];
    for (const [key, value] of Object.entries(params ?? {})) {
        if (value === undefined || value === null || value === '') continue;
        parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
    }
    return parts.length === 0 ? '' : `?${parts.join('&')}`;
}

const seg = (value) => encodeURIComponent(String(value));

export function createApiClient({ getToken, refresh }) {
    async function attempt(method, path, body) {
        const headers = { Authorization: `Bearer ${getToken()}` };
        const init = { method, headers, credentials: 'same-origin' };
        if (body !== undefined) {
            headers['Content-Type'] = 'application/json';
            init.body = JSON.stringify(body);
        }
        return fetch(`${BASE}${path}`, init);
    }

    async function send({ method, path, body }) {
        let response = await attempt(method, path, body);
        if (response.status === 401) {
            const token = await refresh();
            if (token) response = await attempt(method, path, body);
        }
        if (response.status === 204) return null;
        let data = null;
        try {
            data = await response.json();
        } catch {
            data = null;
        }
        if (!response.ok) throw new ApiError(response.status, data);
        return data;
    }

    const get = (path) => send({ method: 'GET', path });
    const post = (path, body) => send({ method: 'POST', path, body });
    const patch = (path, body) => send({ method: 'PATCH', path, body });
    const del = (path, version) => send({ method: 'DELETE', path: `${path}${query({ version })}` });

    const record = (id) => `/records/${seg(id)}`;
    const offer = (id, offerId) => `${record(id)}/offers/${seg(offerId)}`;

    return {
        send,
        listRecords: (params) => get(`/records${query(params)}`),
        createRecord: (body) => post('/records', body),
        getRecord: (id) => get(record(id)),
        patchRecord: (id, body) => patch(record(id), body),
        deleteRecord: (id, version) => del(record(id), version),
        addOffer: (id, body) => post(`${record(id)}/offers`, body),
        patchOffer: (id, offerId, body) => patch(offer(id, offerId), body),
        deleteOffer: (id, offerId, version) => del(offer(id, offerId), version),
        addPrice: (id, offerId, body) => post(`${offer(id, offerId)}/prices`, body),
        patchPrice: (id, offerId, priceId, body) =>
            patch(`${offer(id, offerId)}/prices/${seg(priceId)}`, body),
        deletePrice: (id, offerId, priceId, version) =>
            del(`${offer(id, offerId)}/prices/${seg(priceId)}`, version),
        addExam: (id, body) => post(`${record(id)}/exams`, body),
        patchExam: (id, examId, body) => patch(`${record(id)}/exams/${seg(examId)}`, body),
        deleteExam: (id, examId, version) => del(`${record(id)}/exams/${seg(examId)}`, version),
        listOrganisations: () => get('/organisations'),
        createOrganisation: (body) => post('/organisations', body),
        patchOrganisation: (id, body) => patch(`/organisations/${seg(id)}`, body),
        deleteOrganisation: (id, version) => del(`/organisations/${seg(id)}`, version),
        listQualificationProjects: () => get('/qualification-projects'),
        createQualificationProject: (body) => post('/qualification-projects', body),
        patchQualificationProject: (id, body) => patch(`/qualification-projects/${seg(id)}`, body),
        deleteQualificationProject: (id, version) =>
            del(`/qualification-projects/${seg(id)}`, version),
        getDictionaries: () => get('/dictionaries'),
        createDictionaryEntry: (dictionary, body) => post(`/dictionaries/${seg(dictionary)}`, body),
        patchDictionaryEntry: (dictionary, id, body) =>
            patch(`/dictionaries/${seg(dictionary)}/${seg(id)}`, body),
        deleteDictionaryEntry: (dictionary, id, version) =>
            del(`/dictionaries/${seg(dictionary)}/${seg(id)}`, version),
        impact: (entity, id) => get(`/impact${query({ entity, id })}`),
    };
}
