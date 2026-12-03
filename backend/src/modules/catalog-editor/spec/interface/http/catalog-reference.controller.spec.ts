import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    startCatalogHttpFixture,
    type CatalogHttpFixture,
} from '../../../../price-policy-rag/interface/http/testing/catalog-http-fixture';
import { GetCatalogDictionariesUseCase } from '../../../application/use-cases/get-catalog-dictionaries.use-case';
import { GetEditImpactUseCase } from '../../../application/use-cases/get-edit-impact.use-case';
import { ManageDictionariesUseCase } from '../../../application/use-cases/manage-dictionaries.use-case';
import { ManageOrganisationsUseCase } from '../../../application/use-cases/manage-organisations.use-case';
import { ManageQualificationProjectsUseCase } from '../../../application/use-cases/manage-qualification-projects.use-case';
import {
    CatalogEditConflictError,
    CatalogEditDuplicateError,
    CatalogEditForbiddenError,
    CatalogEditValidationError,
    CatalogEntityInUseError,
    CatalogEntityNotFoundError,
} from '../../../domain/errors';
import { registerCatalogEditorErrorStatuses } from '../../../interface/catalog-editor-error-status';
import { CatalogReferenceController } from '../../../interface/http/catalog-reference.controller';

const organisations = { list: vi.fn(), apply: vi.fn() };
const projects = { list: vi.fn(), apply: vi.fn() };
const dictionaries = { apply: vi.fn() };
const dictionariesList = { execute: vi.fn() };
const impact = { execute: vi.fn() };

const EDITOR = { userId: '0b9a7c2e-1d3f-4a5b-8c6d-7e8f90a1b2c3' };
const UPDATED = new Date('2026-12-01T10:00:00Z');
const organisation = {
    id: 'org-1',
    name: 'Синергия',
    programsCount: 3,
    coursesCount: 1,
    version: 2,
    updatedAt: UPDATED,
    updatedBy: 'user10',
};
const entry = {
    id: 7,
    code: 'distance',
    name: 'Заочная',
    sortOrder: 2,
    usageCount: 4,
    groups: ['distance'],
    version: 1,
    updatedAt: null,
    updatedBy: null,
};

describe('CatalogReferenceController', () => {
    let fixture: CatalogHttpFixture;
    const url = (path: string): string => `${fixture.base}/catalog/editor${path}`;
    const send = (method: string, path: string, body?: unknown, auth = true): Promise<Response> =>
        fetch(url(path), {
            method,
            headers: {
                ...(auth ? fixture.bearer() : {}),
                ...(body === undefined ? {} : { 'content-type': 'application/json' }),
            },
            ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });

    beforeAll(async () => {
        registerCatalogEditorErrorStatuses();
        fixture = await startCatalogHttpFixture({
            controllers: [CatalogReferenceController],
            providers: [
                { provide: ManageOrganisationsUseCase, useValue: organisations },
                { provide: ManageQualificationProjectsUseCase, useValue: projects },
                { provide: ManageDictionariesUseCase, useValue: dictionaries },
                { provide: GetCatalogDictionariesUseCase, useValue: dictionariesList },
                { provide: GetEditImpactUseCase, useValue: impact },
            ],
        });
    });
    afterAll(async () => {
        await fixture.app.close();
    });
    beforeEach(() => {
        for (const m of [
            organisations.list,
            organisations.apply,
            projects.list,
            projects.apply,
            dictionaries.apply,
            dictionariesList.execute,
            impact.execute,
        ]) {
            m.mockReset();
        }
    });

    it('401 без токена', async () => {
        expect((await send('GET', '/organisations', undefined, false)).status).toBe(401);
    });

    describe('организации', () => {
        it('GET: список с числом программ и курсов', async () => {
            organisations.list.mockResolvedValue([organisation]);
            const res = await send('GET', '/organisations');
            expect(res.status).toBe(200);
            expect(await res.json()).toEqual([
                { ...organisation, updatedAt: '2026-12-01T10:00:00.000Z' },
            ]);
            expect(organisations.list).toHaveBeenCalledWith({ editor: EDITOR });
        });

        it('POST: 201 и команда create', async () => {
            organisations.apply.mockResolvedValue(organisation);
            const res = await send('POST', '/organisations', { name: 'Синергия' });
            expect(res.status).toBe(201);
            expect(organisations.apply).toHaveBeenCalledWith({
                editor: EDITOR,
                command: { type: 'create', fields: { name: 'Синергия' } },
            });
        });

        it('POST без названия: 400', async () => {
            expect((await send('POST', '/organisations', {})).status).toBe(400);
            expect(organisations.apply).not.toHaveBeenCalled();
        });

        it('PATCH: команда update', async () => {
            organisations.apply.mockResolvedValue(organisation);
            const res = await send('PATCH', '/organisations/org-1', { version: 2, name: 'Новое' });
            expect(res.status).toBe(200);
            expect(organisations.apply).toHaveBeenCalledWith({
                editor: EDITOR,
                command: {
                    type: 'update',
                    id: 'org-1',
                    expectedVersion: 2,
                    fields: { name: 'Новое' },
                },
            });
        });

        it('DELETE ?version=: 204', async () => {
            organisations.apply.mockResolvedValue(null);
            const res = await send('DELETE', '/organisations/org-1?version=2');
            expect(res.status).toBe(204);
            expect(organisations.apply).toHaveBeenCalledWith({
                editor: EDITOR,
                command: { type: 'delete', id: 'org-1', expectedVersion: 2 },
            });
        });

        it('DELETE без version: 400', async () => {
            expect((await send('DELETE', '/organisations/org-1')).status).toBe(400);
        });
    });

    describe('проекты «Квалификация»', () => {
        const project = { id: 'p-1', name: 'Проект', programsCount: 0, version: 1 };

        it('GET, POST, PATCH, DELETE', async () => {
            projects.list.mockResolvedValue([project]);
            expect((await send('GET', '/qualification-projects')).status).toBe(200);

            projects.apply.mockResolvedValue(project);
            const created = await send('POST', '/qualification-projects', {
                faculty: 'Психологии',
                name: 'Проект',
                price: 60000,
            });
            expect(created.status).toBe(201);
            expect(projects.apply).toHaveBeenLastCalledWith({
                editor: EDITOR,
                command: {
                    type: 'create',
                    fields: { faculty: 'Психологии', name: 'Проект', price: 60000 },
                },
            });

            await send('PATCH', '/qualification-projects/p-1', { version: 1, duration: '3 мес' });
            expect(projects.apply).toHaveBeenLastCalledWith({
                editor: EDITOR,
                command: {
                    type: 'update',
                    id: 'p-1',
                    expectedVersion: 1,
                    fields: { duration: '3 мес' },
                },
            });

            projects.apply.mockResolvedValue(null);
            expect((await send('DELETE', '/qualification-projects/p-1?version=1')).status).toBe(
                204,
            );
        });

        it('отрицательная цена: 400', async () => {
            const res = await send('POST', '/qualification-projects', { name: 'П', price: -1 });
            expect(res.status).toBe(400);
        });
    });

    describe('справочники', () => {
        it('GET /dictionaries: четыре справочника, организации, перечисления', async () => {
            dictionariesList.execute.mockResolvedValue({
                dictionaries: {
                    program_level: [
                        {
                            ...entry,
                            groups: undefined,
                            mark: { version: { value: 1 }, updatedAt: null },
                            updatedByLogin: null,
                        },
                    ],
                    study_format: [],
                    admission_base: [],
                    course_kind: [],
                },
                organisations: [{ id: 'org-1', name: 'Синергия' }],
                enums: { courseTariffs: ['default'] },
            });
            const res = await send('GET', '/dictionaries');
            expect(res.status).toBe(200);
            const body = (await res.json()) as {
                dictionaries: Record<string, { code: string; mark?: unknown }[]>;
                organisations: unknown[];
                enums: unknown;
            };
            expect(Object.keys(body.dictionaries)).toEqual([
                'programLevels',
                'studyFormats',
                'admissionBases',
                'courseKinds',
            ]);
            expect(body.dictionaries.programLevels[0]).toMatchObject({
                id: 7,
                code: 'distance',
                usageCount: 4,
            });
            expect(body.dictionaries.programLevels[0]).not.toHaveProperty('mark');
            expect(body.organisations).toHaveLength(1);
        });

        it('POST /dictionaries/study-formats: 201, вид справочника из пути', async () => {
            dictionaries.apply.mockResolvedValue(entry);
            const res = await send('POST', '/dictionaries/study-formats', {
                code: 'distance',
                name: 'Заочная',
                groups: ['distance'],
            });
            expect(res.status).toBe(201);
            expect(dictionaries.apply).toHaveBeenCalledWith({
                editor: EDITOR,
                dictionary: 'study_format',
                command: {
                    type: 'create',
                    fields: { code: 'distance', name: 'Заочная', groups: ['distance'] },
                },
            });
        });

        it('неизвестный справочник: 404', async () => {
            const res = await send('POST', '/dictionaries/colors', { code: 'a', name: 'b' });
            expect(res.status).toBe(404);
            expect(dictionaries.apply).not.toHaveBeenCalled();
        });

        it('PATCH /dictionaries/course-kinds/7: порядок', async () => {
            dictionaries.apply.mockResolvedValue(entry);
            await send('PATCH', '/dictionaries/course-kinds/7', { version: 1, sortOrder: 3 });
            expect(dictionaries.apply).toHaveBeenCalledWith({
                editor: EDITOR,
                dictionary: 'course_kind',
                command: { type: 'update', id: '7', expectedVersion: 1, fields: { sortOrder: 3 } },
            });
        });

        it('DELETE: 204', async () => {
            dictionaries.apply.mockResolvedValue(null);
            const res = await send('DELETE', '/dictionaries/admission-bases/7?version=1');
            expect(res.status).toBe(204);
            expect(dictionaries.apply).toHaveBeenCalledWith({
                editor: EDITOR,
                dictionary: 'admission_base',
                command: { type: 'delete', id: '7', expectedVersion: 1 },
            });
        });
    });

    describe('impact', () => {
        it('GET /impact?entity=&id=', async () => {
            impact.execute.mockResolvedValue({ programs: 40, courses: 2 });
            const res = await send('GET', '/impact?entity=organisation&id=org-1');
            expect(res.status).toBe(200);
            expect(await res.json()).toEqual({ programs: 40, courses: 2 });
            expect(impact.execute).toHaveBeenCalledWith({
                editor: EDITOR,
                entity: 'organisation',
                id: 'org-1',
            });
        });

        it.each(['entity=colors&id=1', 'entity=organisation', 'id=1'])('400: %s', async (query) => {
            expect((await send('GET', `/impact?${query}`)).status).toBe(400);
        });
    });

    describe('маппинг ошибок домена', () => {
        const rename = (): Promise<Response> =>
            send('PATCH', '/organisations/org-1', { version: 1, name: 'x' });
        const codeOf = async (res: Response): Promise<string> =>
            ((await res.json()) as { code: string }).code;

        it('403', async () => {
            organisations.apply.mockRejectedValue(new CatalogEditForbiddenError());
            const res = await rename();
            expect(res.status).toBe(403);
            expect(await codeOf(res)).toBe('CATALOG_EDIT_FORBIDDEN');
        });

        it('404', async () => {
            organisations.apply.mockRejectedValue(
                new CatalogEntityNotFoundError('организация', 'org-1'),
            );
            expect((await rename()).status).toBe(404);
        });

        it('400 с fieldErrors', async () => {
            organisations.apply.mockRejectedValue(
                new CatalogEditValidationError({ name: 'пусто' }),
            );
            const res = await rename();
            expect(res.status).toBe(400);
            expect(await res.json()).toMatchObject({ fieldErrors: { name: 'пусто' } });
        });

        it('409 CATALOG_EDIT_CONFLICT с версиями', async () => {
            organisations.apply.mockRejectedValue(new CatalogEditConflictError(1, 3));
            const res = await rename();
            expect(res.status).toBe(409);
            expect(await res.json()).toMatchObject({
                code: 'CATALOG_EDIT_CONFLICT',
                expectedVersion: 1,
                actualVersion: 3,
            });
        });

        it('409 CATALOG_EDIT_DUPLICATE', async () => {
            organisations.apply.mockRejectedValue(new CatalogEditDuplicateError('организация'));
            const res = await rename();
            expect(res.status).toBe(409);
            expect(await codeOf(res)).toBe('CATALOG_EDIT_DUPLICATE');
        });

        it('409 CATALOG_ENTITY_IN_USE с числом ссылок', async () => {
            organisations.apply.mockRejectedValue(new CatalogEntityInUseError('организация', 3));
            const res = await rename();
            expect(res.status).toBe(409);
            expect(await res.json()).toMatchObject({
                code: 'CATALOG_ENTITY_IN_USE',
                usageCount: 3,
            });
        });
    });
});
