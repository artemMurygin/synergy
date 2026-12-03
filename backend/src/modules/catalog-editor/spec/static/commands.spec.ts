import { describe, expect, it } from 'vitest';
import {
    toRecordCommand,
    toReferenceCommand,
} from '../../../../../static/catalog-editor/commands.js';

const ID = 'ПРГ-0142';
const enc = encodeURIComponent(ID);

describe('toRecordCommand', () => {
    it('поле записи: PATCH с текущей версией', () => {
        expect(
            toRecordCommand({
                kind: 'field',
                sourceId: ID,
                version: 4,
                field: 'profile',
                value: 'P',
            }),
        ).toEqual({
            method: 'PATCH',
            path: `/records/${enc}`,
            body: { version: 4, profile: 'P' },
        });
    });

    it('раздел описания: info с одним разделом', () => {
        expect(
            toRecordCommand({
                kind: 'info',
                sourceId: ID,
                version: 2,
                section: 'about',
                value: 'T',
            }),
        ).toEqual({
            method: 'PATCH',
            path: `/records/${enc}`,
            body: { version: 2, info: { about: 'T' } },
        });
    });

    it('вариант: добавить, изменить, удалить', () => {
        expect(
            toRecordCommand({
                kind: 'offer-add',
                sourceId: ID,
                version: 1,
                changes: { studyFormat: 'full_time' },
            }),
        ).toEqual({
            method: 'POST',
            path: `/records/${enc}/offers`,
            body: { version: 1, studyFormat: 'full_time' },
        });
        expect(
            toRecordCommand({
                kind: 'offer',
                sourceId: ID,
                version: 2,
                offerId: 'o1',
                field: 'duration',
                value: '4 года',
            }),
        ).toEqual({
            method: 'PATCH',
            path: `/records/${enc}/offers/o1`,
            body: { version: 2, duration: '4 года' },
        });
        expect(
            toRecordCommand({ kind: 'offer-remove', sourceId: ID, version: 3, offerId: 'o1' }),
        ).toEqual({ method: 'DELETE', path: `/records/${enc}/offers/o1?version=3` });
    });

    it('часы варианта: строка приводится к числу, пустая - null', () => {
        const base = { kind: 'offer', sourceId: ID, version: 1, offerId: 'o1', field: 'hours' };
        expect(toRecordCommand({ ...base, value: '72' }).body).toEqual({ version: 1, hours: 72 });
        expect(toRecordCommand({ ...base, value: '  ' }).body).toEqual({ version: 1, hours: null });
        expect(toRecordCommand({ ...base, value: 'abc' }).body).toEqual({
            version: 1,
            hours: 'abc',
        });
    });

    it('цена: сумма с запятой и пробелами приводится к числу', () => {
        expect(
            toRecordCommand({
                kind: 'price',
                sourceId: ID,
                version: 5,
                offerId: 'o1',
                priceId: 'p1',
                field: 'amount',
                value: '98 000,50',
            }),
        ).toEqual({
            method: 'PATCH',
            path: `/records/${enc}/offers/o1/prices/p1`,
            body: { version: 5, amount: 98000.5 },
        });
        expect(
            toRecordCommand({
                kind: 'price-add',
                sourceId: ID,
                version: 5,
                offerId: 'o1',
                changes: { kind: 'standard', period: 'first_year', amount: '1000' },
            }),
        ).toEqual({
            method: 'POST',
            path: `/records/${enc}/offers/o1/prices`,
            body: { version: 5, kind: 'standard', period: 'first_year', amount: 1000 },
        });
        expect(
            toRecordCommand({
                kind: 'price-remove',
                sourceId: ID,
                version: 6,
                offerId: 'o1',
                priceId: 'p1',
            }),
        ).toEqual({
            method: 'DELETE',
            path: `/records/${enc}/offers/o1/prices/p1?version=6`,
        });
    });

    it('испытание: добавить, изменить, удалить', () => {
        expect(
            toRecordCommand({
                kind: 'exam-add',
                sourceId: ID,
                version: 1,
                changes: { kind: 'required', text: 'ЕГЭ' },
            }),
        ).toEqual({
            method: 'POST',
            path: `/records/${enc}/exams`,
            body: { version: 1, kind: 'required', text: 'ЕГЭ' },
        });
        expect(
            toRecordCommand({
                kind: 'exam',
                sourceId: ID,
                version: 2,
                examId: 'e1',
                field: 'text',
                value: 'X',
            }),
        ).toEqual({
            method: 'PATCH',
            path: `/records/${enc}/exams/e1`,
            body: { version: 2, text: 'X' },
        });
        expect(
            toRecordCommand({ kind: 'exam-remove', sourceId: ID, version: 3, examId: 'e1' }),
        ).toEqual({ method: 'DELETE', path: `/records/${enc}/exams/e1?version=3` });
    });

    it('удаление записи и неизвестный вид', () => {
        expect(toRecordCommand({ kind: 'record-remove', sourceId: ID, version: 9 })).toEqual({
            method: 'DELETE',
            path: `/records/${enc}?version=9`,
        });
        expect(() => toRecordCommand({ kind: 'nope', sourceId: ID, version: 1 })).toThrow();
    });
});

describe('toReferenceCommand', () => {
    it('организация: создать, переименовать, удалить', () => {
        expect(
            toReferenceCommand({
                entity: 'organisation',
                action: 'create',
                changes: { name: 'A' },
            }),
        ).toEqual({ method: 'POST', path: '/organisations', body: { name: 'A' } });
        expect(
            toReferenceCommand({
                entity: 'organisation',
                action: 'update',
                id: 'i1',
                version: 3,
                field: 'name',
                value: 'B',
            }),
        ).toEqual({ method: 'PATCH', path: '/organisations/i1', body: { version: 3, name: 'B' } });
        expect(
            toReferenceCommand({ entity: 'organisation', action: 'delete', id: 'i1', version: 4 }),
        ).toEqual({ method: 'DELETE', path: '/organisations/i1?version=4' });
    });

    it('проект Квалификация: поле, цена - число', () => {
        expect(
            toReferenceCommand({
                entity: 'project',
                action: 'update',
                id: 'p1',
                version: 2,
                field: 'price',
                value: '1 500,5',
            }),
        ).toEqual({
            method: 'PATCH',
            path: '/qualification-projects/p1',
            body: { version: 2, price: 1500.5 },
        });
        expect(
            toReferenceCommand({
                entity: 'project',
                action: 'update',
                id: 'p1',
                version: 2,
                field: 'price',
                value: '',
            }).body,
        ).toEqual({ version: 2, price: null });
        expect(
            toReferenceCommand({ entity: 'project', action: 'delete', id: 'p1', version: 2 }),
        ).toEqual({ method: 'DELETE', path: '/qualification-projects/p1?version=2' });
    });

    it('значение справочника и его группы', () => {
        expect(
            toReferenceCommand({
                entity: 'dictionary',
                dictionary: 'study-formats',
                action: 'create',
                changes: { code: 'x', name: 'X', groups: ['distance'] },
            }),
        ).toEqual({
            method: 'POST',
            path: '/dictionaries/study-formats',
            body: { code: 'x', name: 'X', groups: ['distance'] },
        });
        expect(
            toReferenceCommand({
                entity: 'dictionary',
                dictionary: 'study-formats',
                action: 'update',
                id: 7,
                version: 2,
                field: 'groups',
                value: ['distance', 'offline'],
            }),
        ).toEqual({
            method: 'PATCH',
            path: '/dictionaries/study-formats/7',
            body: { version: 2, groups: ['distance', 'offline'] },
        });
        expect(
            toReferenceCommand({
                entity: 'dictionary',
                dictionary: 'course-kinds',
                action: 'update',
                id: 3,
                version: 1,
                field: 'sortOrder',
                value: '4',
            }).body,
        ).toEqual({ version: 1, sortOrder: 4 });
        expect(
            toReferenceCommand({
                entity: 'dictionary',
                dictionary: 'course-kinds',
                action: 'delete',
                id: 3,
                version: 1,
            }),
        ).toEqual({ method: 'DELETE', path: '/dictionaries/course-kinds/3?version=1' });
    });

    it('неизвестная сущность - ошибка', () => {
        expect(() => toReferenceCommand({ entity: 'x', action: 'create' })).toThrow();
    });
});
