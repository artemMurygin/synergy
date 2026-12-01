import { describe, expect, it } from 'vitest';
import { ArgumentInvalidError } from '../../../../shared/errors';
import { CallFilter } from './call-filter.value-object';
import { EmployeeKey } from './employee-key.value-object';

const bad = (props: Parameters<typeof CallFilter.create>[0]): void => {
    expect(() => CallFilter.create(props)).toThrow(ArgumentInvalidError);
};

describe('CallFilter', () => {
    it('allows an empty filter, period.by defaults to created', () => {
        const f = CallFilter.empty();
        expect(f.projectIds).toEqual([]);
        expect(f.period.by).toBe('created');
        expect(f.tags).toEqual({ anyOf: [], allOf: [], noneOf: [] });
        expect(f.isEmpty()).toBe(true);
    });

    it('keeps provided conditions', () => {
        const f = CallFilter.create({
            projectIds: ['p1'],
            employeeKeys: [EmployeeKey.fromCall('a@x.test', null)],
            period: { from: new Date('2026-01-01'), to: new Date('2026-02-01'), by: 'scored' },
            scorePercent: { min: 10, max: 90 },
            problem: true,
            metrics: [{ metricId: 'm1', status: 'failed' }],
            text: { query: 'цена', in: ['transcript'] },
        });
        expect(f.period.by).toBe('scored');
        expect(f.isEmpty()).toBe(false);
        expect(f.metrics[0].metricId).toBe('m1');
    });

    it('rejects min > max for ranges', () => {
        bad({ scorePercent: { min: 5, max: 1 } });
        bad({ score: { min: 5, max: 1 } });
        bad({ durationSeconds: { min: 5, max: 1 } });
        bad({ metrics: [{ metricId: 'm1', scorePercent: { min: 5, max: 1 } }] });
        bad({ metrics: [{ metricId: 'm1', score: { min: 5, max: 1 } }] });
        bad({ metricGroups: [{ groupId: 'g1', scorePercent: { min: 5, max: 1 } }] });
    });

    it('accepts min == max', () => {
        expect(() => CallFilter.create({ scorePercent: { min: 5, max: 5 } })).not.toThrow();
    });

    it('requires from < to', () => {
        bad({ period: { from: new Date('2026-02-01'), to: new Date('2026-01-01') } });
        bad({ period: { from: new Date('2026-02-01'), to: new Date('2026-02-01') } });
        expect(() => CallFilter.create({ period: { from: new Date('2026-01-01') } })).not.toThrow();
    });

    it('requires non-empty text.in and text.query', () => {
        bad({ text: { query: 'x', in: [] } });
        bad({ text: { query: '  ', in: ['summaries'] } });
    });

    describe('запрет поиска по номеру телефона', () => {
        const create = (
            query: string,
            extra: Partial<Parameters<typeof CallFilter.create>[0]> = {},
        ): CallFilter => CallFilter.create({ text: { query, in: ['summaries'] }, ...extra });

        it.each([
            '+7 (900) 000-00-00',
            '8.900.000.00.00',
            '"900" "0000000"',
            '9000000',
            '+7 90 1234-56-78',
            '8 (90) 12.34.5678',
            '9000-00-00',
            '90.00.0000',
            '8900-12-34 567',
            '900-2000-01-01-00',
            '8\u2011900\u2011000\u201100\u201100',
            '8\u2013900\u2013000\u201300\u201300',
            '8\u2010900\u2010000\u201000\u201000',
            '8\u2212900\u2212000\u221200\u221200',
            '8\u00AD900\u00AD000\u00AD00\u00AD00',
            '8\u200B900\u200B000\u200B00\u200B00',
        ])('отклоняет %s без значения в тексте ошибки', (query) => {
            let error: unknown;
            try {
                create(query);
            } catch (e) {
                error = e;
            }
            expect(error).toBeInstanceOf(ArgumentInvalidError);
            const message = (error as Error).message;
            expect(message).toContain('поиск по номеру телефона не поддерживается');
            expect(message).not.toContain('900');
            expect(message).not.toContain(query);
        });

        it.each([
            'рассрочка',
            '150 000',
            '2026-11-01',
            '01.11.2026',
            'с 01.11.2026 по 30.11.2026',
            '01.11.2026-30.11.2026',
            '2026-11-01-2026-11-30',
        ])('пропускает %s', (query) => {
            expect(() => create(query)).not.toThrow();
        });

        it('дата вместе с номером отклоняется', () => {
            expect(() => create('01.11.2026 9000000')).toThrow(ArgumentInvalidError);
            expect(() => create('01.11.2026-30.11.2026-9000000')).toThrow(ArgumentInvalidError);
            expect(() => create('2026-11-01 +7 900 000 00 00')).toThrow(ArgumentInvalidError);
        });

        it('значения fields не проверяются', () => {
            expect(() => create('цена', { fields: { field1: ['9000000'] } })).not.toThrow();
        });
    });

    it('limits other arrays to 50 values', () => {
        const many = (n: number): string[] => Array.from({ length: n }, (_, i) => `v${String(i)}`);
        expect(() => CallFilter.create({ projectIds: many(50) })).not.toThrow();
        bad({ projectIds: many(51) });
        bad({ callTypes: many(51) });
        bad({ tags: { anyOf: many(51) } });
        bad({ fields: { field1: many(51) } });
        bad({ metrics: Array.from({ length: 51 }, (_, i) => ({ metricId: `m${String(i)}` })) });
    });

    it('limits employeeKeys and excludedEmployeeKeys to 5000 values', () => {
        const keys = (n: number): EmployeeKey[] =>
            Array.from({ length: n }, (_, i) => EmployeeKey.fromCall(`e${String(i)}@x.test`, null));
        expect(() => CallFilter.create({ employeeKeys: keys(51) })).not.toThrow();
        expect(() => CallFilter.create({ employeeKeys: keys(5000) })).not.toThrow();
        expect(() => CallFilter.create({ excludedEmployeeKeys: keys(5000) })).not.toThrow();
        bad({ employeeKeys: keys(5001) });
        bad({ excludedEmployeeKeys: keys(5001) });
    });

    it('excludedEmployeeKeys делают фильтр непустым', () => {
        const f = CallFilter.create({
            excludedEmployeeKeys: [EmployeeKey.fromCall('a@x.test', null)],
        });
        expect(f.excludedEmployeeKeys.map((k) => k.value)).toEqual(['a@x.test']);
        expect(f.isEmpty()).toBe(false);
        expect(CallFilter.empty().excludedEmployeeKeys).toEqual([]);
    });

    it('rejects overlap between tags.allOf and tags.noneOf', () => {
        bad({ tags: { allOf: ['t1', 't2'], noneOf: ['t2'] } });
        expect(() => CallFilter.create({ tags: { allOf: ['t1'], noneOf: ['t2'] } })).not.toThrow();
    });
});
