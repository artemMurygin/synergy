import { describe, expect, it } from 'vitest';

import type { SourceRecord } from '../domain/catalog-source';
import { MissingColumnsError } from '../domain/errors';
import coursesGridJson from './fixtures/courses.grid.json';
import { glueShortCourses } from './glue-short-courses';
import { parseSheet } from './parse-sheet';
import { COURSES_SHEET } from './sheet-specs';

const REGISTRY = '1b-10-short-courses';

function record(sourceId: string, fields: Record<string, string>): SourceRecord {
    const cells = new Map(
        Object.entries({ 'service.batch': '', ...fields }).map(
            ([fieldId, value]) => [fieldId, { value, links: [] }] as const,
        ),
    );
    return { sourceId, cells, labels: new Map() };
}

function registryRow(id: string, name: string, price = '1000', duration = '3 мес.'): SourceRecord {
    return record(id, {
        'service.batch': REGISTRY,
        'product.name': name,
        'product.price': price,
        'product.duration': duration,
    });
}

describe('glueShortCourses', () => {
    it('склеивает строки реестра по нормализованному названию', () => {
        const result = glueShortCourses([
            registryRow('КРС-0001', 'Дизайн-мышление'),
            registryRow('КРС-0002', '  дизайн-мышление '),
            registryRow('КРС-0003', 'Дизайн-мышление'),
        ]);
        expect(result.groups).toHaveLength(1);
        expect(result.groups[0]?.records.map((item) => item.sourceId)).toEqual([
            'КРС-0001',
            'КРС-0002',
            'КРС-0003',
        ]);
        expect(result.conflicts).toEqual([]);
    });

    it('схлопывает пробелы и считает ё = е', () => {
        const result = glueShortCourses([
            registryRow('КРС-0001', 'Всё  о  дизайне'),
            registryRow('КРС-0002', 'все о дизайне'),
        ]);
        expect(result.groups).toHaveLength(1);
    });

    it('разная цена даёт разные курсы и расхождение в отчёте', () => {
        const result = glueShortCourses([
            registryRow('КРС-0001', 'Курс', '1000'),
            registryRow('КРС-0002', 'Курс', '2000'),
        ]);
        expect(result.groups).toHaveLength(2);
        expect(result.conflicts).toHaveLength(1);
        expect(result.conflicts[0]?.name).toBe('Курс');
        expect(result.conflicts[0]?.subgroups.map((item) => item.sourceIds)).toEqual([
            ['КРС-0001'],
            ['КРС-0002'],
        ]);
    });

    it('разный срок даёт разные курсы, срок сравнивается нормализованным', () => {
        const same = glueShortCourses([
            registryRow('КРС-0001', 'Курс', '1000', '3 мес.'),
            registryRow('КРС-0002', 'Курс', '1 000', '3  МЕС.'),
        ]);
        expect(same.groups).toHaveLength(1);

        const different = glueShortCourses([
            registryRow('КРС-0001', 'Курс', '1000', '3 мес.'),
            registryRow('КРС-0002', 'Курс', '1000', '6 мес.'),
        ]);
        expect(different.groups).toHaveLength(2);
        expect(different.conflicts).toHaveLength(1);
    });

    it('строки вне реестра не склеиваются и не дают отчёта о дублях', () => {
        const outside = (id: string): SourceRecord =>
            record(id, {
                'service.batch': 'other',
                'product.name': 'Вокал',
                'product.price': '1000',
                'product.duration': '3 мес.',
            });
        const result = glueShortCourses([outside('КРС-0001'), outside('КРС-0002')]);
        expect(result.groups).toHaveLength(2);
        expect(result.conflicts).toEqual([]);
        expect(result).not.toHaveProperty('possibleDuplicates');
    });

    it('строка реестра и строка вне реестра с одним названием не склеиваются', () => {
        const result = glueShortCourses([
            registryRow('КРС-0001', 'Курс'),
            record('КРС-0002', {
                'service.batch': '',
                'product.name': 'Курс',
                'product.price': '1000',
                'product.duration': '3 мес.',
            }),
        ]);
        expect(result.groups).toHaveLength(2);
    });

    it('порядок групп — по первой строке листа', () => {
        const result = glueShortCourses([
            registryRow('КРС-0001', 'Б'),
            registryRow('КРС-0002', 'А'),
            registryRow('КРС-0003', 'Б'),
        ]);
        expect(result.groups.map((group) => group.records[0]?.sourceId)).toEqual([
            'КРС-0001',
            'КРС-0002',
        ]);
    });

    it('нет колонки service.batch — ошибка, а не молчаливая склейка', () => {
        const withoutBatch: SourceRecord = {
            sourceId: 'КРС-0001',
            cells: new Map([['product.name', { value: 'Курс', links: [] }]]),
            labels: new Map(),
        };
        expect(() => glueShortCourses([withoutBatch])).toThrow(MissingColumnsError);
    });

    it('на фикстуре число групп не больше числа строк, строки не теряются', () => {
        const { records } = parseSheet(coursesGridJson, COURSES_SHEET);
        const result = glueShortCourses(records);
        const total = result.groups.reduce((sum, group) => sum + group.records.length, 0);
        expect(total).toBe(records.length);
        expect(result.groups.length).toBeLessThanOrEqual(records.length);
    });
});
