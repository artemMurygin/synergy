import { describe, expect, it } from 'vitest';

import type { ProgramExamRow } from '../domain/catalog-plan';
import type { SourceRecord } from '../domain/catalog-source';
import { mapProgramExams } from './map-program-exams';

function record(fields: Record<string, string>): SourceRecord {
    return {
        sourceId: 'ПРГ-0001',
        cells: new Map(Object.entries(fields).map(([k, value]) => [k, { value, links: [] }])),
        labels: new Map(),
    };
}

function run(fields: Record<string, string>): Omit<ProgramExamRow, 'id'>[] {
    return mapProgramExams(record(fields), 'p1').map(({ id: _id, ...rest }) => rest);
}

describe('mapProgramExams', () => {
    it('переносит все колонки по таблице спеки', () => {
        expect(
            run({
                'exam.grade11.required': 'Русский',
                'exam.grade11.choice': 'Химия',
                'exam.spo.all': 'Собеседование',
                'exam.vo.all': 'Тест',
                'exam.any.all': 'Любая база',
                'exam.audition': 'Прослушивание',
            }),
        ).toEqual([
            { programId: 'p1', admissionBaseCode: 'grade11', kind: 'required', text: 'Русский' },
            { programId: 'p1', admissionBaseCode: 'grade11', kind: 'choice', text: 'Химия' },
            { programId: 'p1', admissionBaseCode: 'spo', kind: 'all', text: 'Собеседование' },
            { programId: 'p1', admissionBaseCode: 'vo', kind: 'all', text: 'Тест' },
            { programId: 'p1', admissionBaseCode: null, kind: 'all', text: 'Любая база' },
            { programId: 'p1', admissionBaseCode: null, kind: 'audition', text: 'Прослушивание' },
        ]);
    });

    it('обрезает края и сохраняет внутренние переводы строк', () => {
        const rows = run({
            'exam.grade11.required': '  \n1. Химия 36\n2. Биология 36\n 3. Русский \n',
        });
        expect(rows[0].text).toBe('1. Химия 36\n2. Биология 36\n 3. Русский');
    });

    it('пустые значения и «нет» без учёта регистра и пробелов не дают строки', () => {
        expect(
            run({
                'exam.grade11.required': '-',
                'exam.grade11.choice': ' нет ',
                'exam.spo.all': 'НЕТ',
                'exam.vo.all': '—',
                'exam.any.all': '   ',
                'exam.audition': 'Нет',
            }),
        ).toEqual([]);
    });

    it('«Нет экзаменов» переносится как есть', () => {
        expect(run({ 'exam.any.all': 'Нет экзаменов' })).toEqual([
            { programId: 'p1', admissionBaseCode: null, kind: 'all', text: 'Нет экзаменов' },
        ]);
    });

    it('нет колонок exam.* — пустой результат', () => {
        expect(run({ 'program.direction': 'Экономика' })).toEqual([]);
    });

    it('id уникальны и берутся из генератора', () => {
        let n = 0;
        const rows = mapProgramExams(
            record({ 'exam.spo.all': 'А', 'exam.vo.all': 'Б' }),
            'p1',
            () => `id${String(++n)}`,
        );
        expect(rows.map((r) => r.id)).toEqual(['id1', 'id2']);
    });
});
