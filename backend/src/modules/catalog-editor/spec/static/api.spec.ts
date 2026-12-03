import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApiClient, type ApiClient } from '../../../../../static/catalog-editor/api.js';

function json(status: number, body: unknown): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
    });
}

interface Call {
    url: string;
    init: RequestInit;
}
const calls = (mock: ReturnType<typeof vi.fn>): Call[] =>
    mock.mock.calls.map(([url, init]) => ({ url: String(url), init: init as RequestInit }));
const bearer = (c: Call): string | undefined =>
    (c.init.headers as Record<string, string>).Authorization;

describe('api.js', () => {
    const fetchMock = vi.fn();
    let token = 'tok-1';
    const refresh = vi.fn();
    const api = (): ApiClient => createApiClient({ getToken: () => token, refresh });

    beforeEach(() => {
        fetchMock.mockReset();
        refresh.mockReset();
        token = 'tok-1';
        vi.stubGlobal('fetch', fetchMock);
    });

    it('listRecords: GET с Bearer и параметрами, пустые пропускаются', async () => {
        const page = { items: [], total: 0, page: 1, pageSize: 50 };
        fetchMock.mockResolvedValueOnce(json(200, page));

        const result = await api().listRecords({
            kind: 'program',
            q: 'мен',
            level: '',
            page: 2,
        });

        expect(result).toEqual(page);
        const [call] = calls(fetchMock);
        expect(call.url).toBe('/catalog/editor/records?kind=program&q=%D0%BC%D0%B5%D0%BD&page=2');
        expect(call.init.method).toBe('GET');
        expect(bearer(call)).toBe('Bearer tok-1');
    });

    it('методы записей: пути, глаголы, тела; sourceId кодируется', async () => {
        fetchMock.mockImplementation(() => Promise.resolve(json(200, { ok: true })));
        const c = api();
        const id = 'ПРГ-0001';
        const enc = encodeURIComponent(id);

        await c.createRecord({ kind: 'program', direction: 'X' });
        await c.getRecord(id);
        await c.patchRecord(id, { version: 1, profile: 'P' });
        await c.addOffer(id, { version: 2, studyFormat: 'full_time' });
        await c.patchOffer(id, 'o1', { version: 3, duration: '4 года' });
        await c.addPrice(id, 'o1', { version: 4, kind: 'standard', amount: 100 });
        await c.patchPrice(id, 'o1', 'p1', { version: 5, amount: 200 });
        await c.addExam(id, { version: 6, kind: 'required', text: 'T' });
        await c.patchExam(id, 'e1', { version: 7, text: 'U' });

        const got = calls(fetchMock).map((x) => `${x.init.method ?? ''} ${x.url}`);
        expect(got).toEqual([
            'POST /catalog/editor/records',
            `GET /catalog/editor/records/${enc}`,
            `PATCH /catalog/editor/records/${enc}`,
            `POST /catalog/editor/records/${enc}/offers`,
            `PATCH /catalog/editor/records/${enc}/offers/o1`,
            `POST /catalog/editor/records/${enc}/offers/o1/prices`,
            `PATCH /catalog/editor/records/${enc}/offers/o1/prices/p1`,
            `POST /catalog/editor/records/${enc}/exams`,
            `PATCH /catalog/editor/records/${enc}/exams/e1`,
        ]);
        const first = calls(fetchMock)[0];
        expect(JSON.parse(first.init.body as string)).toEqual({
            kind: 'program',
            direction: 'X',
        });
        expect((first.init.headers as Record<string, string>)['Content-Type']).toBe(
            'application/json',
        );
    });

    it('DELETE: версия в query, ответ 204 - null', async () => {
        fetchMock.mockImplementation(() => Promise.resolve(new Response(null, { status: 204 })));
        const c = api();

        expect(await c.deleteRecord('КРС-0002', 4)).toBeNull();
        await c.deleteOffer('КРС-0002', 'o1', 5);
        await c.deletePrice('КРС-0002', 'o1', 'p1', 6);
        await c.deleteExam('ПРГ-0001', 'e1', 7);

        const urls = calls(fetchMock).map((x) => x.url);
        expect(urls[0]).toBe(`/catalog/editor/records/${encodeURIComponent('КРС-0002')}?version=4`);
        expect(urls[1]).toMatch(/\/offers\/o1\?version=5$/);
        expect(urls[2]).toMatch(/\/offers\/o1\/prices\/p1\?version=6$/);
        expect(urls[3]).toMatch(/\/exams\/e1\?version=7$/);
        expect(calls(fetchMock)[0].init.body).toBeUndefined();
    });

    it('справочные эндпоинты: организации, проекты, справочники, impact', async () => {
        fetchMock.mockImplementation(() => Promise.resolve(json(200, {})));
        const c = api();

        await c.listOrganisations();
        await c.createOrganisation({ name: 'A' });
        await c.patchOrganisation('id1', { version: 1, name: 'B' });
        await c.deleteOrganisation('id1', 2);
        await c.listQualificationProjects();
        await c.createQualificationProject({ name: 'Q' });
        await c.patchQualificationProject('id2', { version: 1, name: 'R' });
        await c.deleteQualificationProject('id2', 2);
        await c.getDictionaries();
        await c.createDictionaryEntry('study-formats', { code: 'x', name: 'X' });
        await c.patchDictionaryEntry('study-formats', 7, { version: 1, sortOrder: 3 });
        await c.deleteDictionaryEntry('course-kinds', 7, 2);
        await c.impact('study_format', '7');

        expect(calls(fetchMock).map((x) => `${x.init.method ?? ''} ${x.url}`)).toEqual([
            'GET /catalog/editor/organisations',
            'POST /catalog/editor/organisations',
            'PATCH /catalog/editor/organisations/id1',
            'DELETE /catalog/editor/organisations/id1?version=2',
            'GET /catalog/editor/qualification-projects',
            'POST /catalog/editor/qualification-projects',
            'PATCH /catalog/editor/qualification-projects/id2',
            'DELETE /catalog/editor/qualification-projects/id2?version=2',
            'GET /catalog/editor/dictionaries',
            'POST /catalog/editor/dictionaries/study-formats',
            'PATCH /catalog/editor/dictionaries/study-formats/7',
            'DELETE /catalog/editor/dictionaries/course-kinds/7?version=2',
            'GET /catalog/editor/impact?entity=study_format&id=7',
        ]);
    });

    it('send({method,path,body}) выполняет команду из commands.js', async () => {
        fetchMock.mockResolvedValueOnce(json(200, { version: 3 }));

        const result = await api().send({
            method: 'PATCH',
            path: '/records/X',
            body: { version: 2 },
        });

        expect(result).toEqual({ version: 3 });
        expect(calls(fetchMock)[0].url).toBe('/catalog/editor/records/X');
    });

    it('401: один refresh и один повтор с новым токеном', async () => {
        refresh.mockImplementation(() => {
            token = 'tok-2';
            return Promise.resolve('tok-2');
        });
        fetchMock
            .mockResolvedValueOnce(json(401, { code: 'TOKEN_EXPIRED' }))
            .mockResolvedValueOnce(json(200, { sourceId: 'X' }));

        const result = await api().getRecord('X');

        expect(result).toEqual({ sourceId: 'X' });
        expect(refresh).toHaveBeenCalledTimes(1);
        const [first, second] = calls(fetchMock);
        expect(bearer(first)).toBe('Bearer tok-1');
        expect(bearer(second)).toBe('Bearer tok-2');
    });

    it('401 после повтора - ошибка, второго refresh нет', async () => {
        refresh.mockResolvedValue('tok-2');
        fetchMock.mockImplementation(() => Promise.resolve(json(401, { code: 'TOKEN_INVALID' })));

        await expect(api().getRecord('X')).rejects.toMatchObject({
            status: 401,
            code: 'TOKEN_INVALID',
        });
        expect(refresh).toHaveBeenCalledTimes(1);
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('401 и refresh не дал токена - ошибка без повтора', async () => {
        refresh.mockResolvedValue(null);
        fetchMock.mockResolvedValueOnce(json(401, { code: 'TOKEN_INVALID' }));

        await expect(api().getRecord('X')).rejects.toMatchObject({ status: 401 });
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('400: fieldErrors по полям', async () => {
        fetchMock.mockResolvedValueOnce(
            json(400, {
                statusCode: 400,
                code: 'CATALOG_VALIDATION',
                message: 'Ошибки валидации: hours',
                fieldErrors: { hours: 'целое число больше 0' },
            }),
        );

        await expect(api().patchRecord('X', { version: 1 })).rejects.toMatchObject({
            status: 400,
            code: 'CATALOG_VALIDATION',
            fieldErrors: { hours: 'целое число больше 0' },
        });
    });

    it('400 без fieldErrors (Zod-пайп): fieldErrors пустой, message сохранён', async () => {
        fetchMock.mockResolvedValueOnce(json(400, { statusCode: 400, message: 'bad query' }));

        const error = await api()
            .listRecords({ kind: 'program' })
            .catch((e: unknown) => e);

        expect(error).toMatchObject({ status: 400, fieldErrors: {}, message: 'bad query' });
    });

    it('409 конфликт: entity - актуальная запись из ответа', async () => {
        const current = { sourceId: 'ПРГ-0142', version: 5, updatedBy: 'Петров С.' };
        fetchMock.mockResolvedValueOnce(
            json(409, { code: 'CATALOG_EDIT_CONFLICT', message: 'stale', current }),
        );

        await expect(api().patchRecord('ПРГ-0142', { version: 4 })).rejects.toMatchObject({
            status: 409,
            code: 'CATALOG_EDIT_CONFLICT',
            entity: current,
        });
    });

    it('409 используется: entity - имя сущности', async () => {
        fetchMock.mockResolvedValueOnce(
            json(409, { code: 'CATALOG_ENTITY_IN_USE', entity: 'organisation', usageCount: 3 }),
        );

        await expect(api().deleteOrganisation('i', 1)).rejects.toMatchObject({
            status: 409,
            code: 'CATALOG_ENTITY_IN_USE',
            entity: 'organisation',
        });
    });

    it('ответ не JSON (502) - ошибка со status, без падения разбора', async () => {
        fetchMock.mockResolvedValueOnce(new Response('<html>', { status: 502 }));

        await expect(api().getDictionaries()).rejects.toMatchObject({
            status: 502,
            fieldErrors: {},
        });
    });
});
