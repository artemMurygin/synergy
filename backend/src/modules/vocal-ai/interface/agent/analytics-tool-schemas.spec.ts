import { describe, expect, it } from 'vitest';
import { ArgumentInvalidError } from '../../../../shared/errors';
import {
    AggregateInput,
    CallFilterInput,
    GetCallInput,
    LookupInput,
    SearchCallsInput,
    describeDomainError,
    formatValidationError,
    toAggregationSpec,
    toResolveInput,
    toSearchSpec,
    toSectionsSpec,
} from './analytics-tool-schemas';

const fail = (schema: typeof CallFilterInput | typeof AggregateInput, input: unknown): string => {
    const result = schema.safeParse(input);
    expect(result.success).toBe(false);
    return result.success ? '' : formatValidationError(result.error, schema);
};

describe('CallFilterInput', () => {
    it('принимает пустой фильтр и полный набор условий', () => {
        expect(CallFilterInput.safeParse({}).success).toBe(true);
        expect(
            CallFilterInput.safeParse({
                projectIds: ['p1'],
                employees: ['Иванов Иван'],
                period: { from: '2026-01-01', to: '2026-01-31', by: 'completed' },
                scorePercent: { min: 50 },
                metrics: [{ metricId: '1', status: 'failed' }],
                tags: { anyOf: ['11'] },
                text: { query: 'скидка', in: ['transcript'] },
            }).success,
        ).toBe(true);
    });

    it('отклоняет лишнее поле и подсказывает допустимые', () => {
        const text = fail(CallFilterInput, { manager: 'Иванов' });
        expect(text).toContain('лишнее поле «manager»');
        expect(text).toContain('Допустимые поля');
        expect(text).toContain('employees');
    });

    it('отклоняет лишнее вложенное поле с путём', () => {
        const text = fail(CallFilterInput, { period: { from: '2026-01-01', until: '2026-02-01' } });
        expect(text).toContain('period');
        expect(text).toContain('«until»');
        expect(text).toContain('from, to, by');
    });

    it('показывает допустимые значения enum', () => {
        const text = fail(CallFilterInput, { period: { by: 'weekly' } });
        expect(text).toContain('period.by');
        expect(text).toContain('created, completed, scored');
    });

    it('ограничивает массивы 50 элементами и длину строк', () => {
        const many = Array.from({ length: 51 }, (_, i) => `p${String(i)}`);
        expect(fail(CallFilterInput, { projectIds: many })).toContain('projectIds');
        expect(CallFilterInput.safeParse({ employees: ['x'.repeat(201)] }).success).toBe(false);
        expect(
            CallFilterInput.safeParse({ text: { query: 'x'.repeat(301), in: ['summaries'] } })
                .success,
        ).toBe(false);
    });

    it('требует непустой text.in и корректную дату', () => {
        expect(CallFilterInput.safeParse({ text: { query: 'a', in: [] } }).success).toBe(false);
        expect(fail(CallFilterInput, { period: { from: 'вчера' } })).toContain('period.from');
    });
});

describe('toResolveInput', () => {
    it('даты-даты считаются по Москве, to включает день', () => {
        const parsed = CallFilterInput.parse({ period: { from: '2026-01-01', to: '2026-01-31' } });
        const out = toResolveInput(parsed);
        expect(out.period?.from?.toISOString()).toBe('2025-12-31T21:00:00.000Z');
        expect(out.period?.to?.toISOString()).toBe('2026-01-31T21:00:00.000Z');
    });

    it('без фильтра возвращает пустой вход', () => {
        expect(toResolveInput(undefined)).toEqual({});
    });
});

describe('входы тулов', () => {
    it('lookup: enum kind, лишнее поле отклоняется', () => {
        expect(LookupInput.safeParse({ kind: 'employee', query: 'Иванов' }).success).toBe(true);
        expect(LookupInput.safeParse({ kind: 'person', query: 'x' }).success).toBe(false);
        expect(LookupInput.safeParse({ kind: 'tag', query: 'x', extra: 1 }).success).toBe(false);
    });

    it('aggregate: groupBy <= 2, limit <= 500, enum показателей', () => {
        expect(
            AggregateInput.safeParse({ groupBy: ['employee', 'month'], measures: ['calls'] })
                .success,
        ).toBe(true);
        expect(AggregateInput.safeParse({ groupBy: ['employee', 'month', 'day'] }).success).toBe(
            false,
        );
        expect(AggregateInput.safeParse({ limit: 501 }).success).toBe(false);
        const text = fail(AggregateInput, { measures: ['revenue'] });
        expect(text).toContain('measures.0');
        expect(text).toContain('avg_score_pct');
    });

    it('aggregate: лишнее поле верхнего уровня отклоняется с подсказкой', () => {
        expect(fail(AggregateInput, { group_by: ['employee'] })).toContain('groupBy');
    });

    it('search_calls: limit <= 100, include enum', () => {
        expect(SearchCallsInput.safeParse({ limit: 100, include: ['tags'] }).success).toBe(true);
        expect(SearchCallsInput.safeParse({ limit: 101 }).success).toBe(false);
        expect(SearchCallsInput.safeParse({ include: ['all'] }).success).toBe(false);
    });

    it('get_call: callId обязателен, transcript и раздел transcript недопустимы', () => {
        expect(GetCallInput.safeParse({ callId: 5 }).success).toBe(true);
        expect(GetCallInput.safeParse({}).success).toBe(false);
        expect(GetCallInput.safeParse({ callId: 5, transcript: { window: 1 } }).success).toBe(
            false,
        );
        expect(GetCallInput.safeParse({ callId: 5, sections: ['transcript'] }).success).toBe(false);
    });
});

describe('спецификации и ошибки домена', () => {
    it('несовместимый показатель даёт текст «Неподходящий показатель»', () => {
        const input = AggregateInput.parse({ measures: ['metric_avg_pct'] });
        let message: string | null = null;
        try {
            toAggregationSpec(input);
        } catch (error) {
            message = describeDomainError(error);
        }
        expect(message).toContain('Неподходящий показатель');
    });

    it('metricIds: 1..50 числовых id, конфликт с metricId возвращается текстом', () => {
        expect(AggregateInput.safeParse({ metricIds: ['1', '2'] }).success).toBe(true);
        expect(AggregateInput.safeParse({ metricIds: [] }).success).toBe(false);
        expect(
            AggregateInput.safeParse({
                metricIds: Array.from({ length: 51 }, (_, i) => String(i + 1)),
            }).success,
        ).toBe(false);
        expect(AggregateInput.safeParse({ metricIds: ['abc'] }).success).toBe(false);
        const ok = toAggregationSpec(
            AggregateInput.parse({ measures: ['metric_avg_pct'], metricIds: ['1', '2'] }),
        );
        expect(ok.metricIds).toEqual(['1', '2']);
        let message: string | null = null;
        try {
            toAggregationSpec(AggregateInput.parse({ metricId: '1', metricIds: ['2'] }));
        } catch (error) {
            message = describeDomainError(error);
        }
        expect(message).toContain('передайте metricId или metricIds, не оба');
    });

    it('описание не глотает посторонние ошибки', () => {
        expect(describeDomainError(new Error('boom'))).toBeNull();
        expect(describeDomainError(new ArgumentInvalidError('x'))).toBe('x');
    });

    it('строит корректные spec', () => {
        expect(toAggregationSpec(AggregateInput.parse({ groupBy: ['employee'] })).limit).toBe(50);
        expect(toSearchSpec(SearchCallsInput.parse({})).limit).toBe(20);
        expect(toSectionsSpec(GetCallInput.parse({ callId: 1 })).sections).toEqual(['main']);
    });
});

describe('числовые id справочников', () => {
    it('отклоняет нечисловой id метрики, группы и тега', () => {
        expect(CallFilterInput.safeParse({ metrics: [{ metricId: 'm1' }] }).success).toBe(false);
        expect(
            CallFilterInput.safeParse({ metricGroups: [{ groupId: 'Скрипт', scorePercent: {} }] })
                .success,
        ).toBe(false);
        expect(CallFilterInput.safeParse({ tags: { anyOf: ['Горячий'] } }).success).toBe(false);
        expect(CallFilterInput.safeParse({ metrics: [{ metricId: '12' }] }).success).toBe(true);
    });
});

describe('отбор по людям и отделам', () => {
    it('employeeIds до 50, 51 отклоняется', () => {
        const ids = (n: number): string[] => Array.from({ length: n }, (_, i) => `u${String(i)}`);
        expect(CallFilterInput.safeParse({ employeeIds: ids(50) }).success).toBe(true);
        expect(fail(CallFilterInput, { employeeIds: ids(51) })).toContain('employeeIds');
    });

    it('departments до 100, 101 даёт понятную ошибку', () => {
        const deps = (n: number): string[] => Array.from({ length: n }, (_, i) => `d${String(i)}`);
        expect(CallFilterInput.safeParse({ departments: deps(100) }).success).toBe(true);
        const text = fail(CallFilterInput, { departments: deps(101) });
        expect(text).toContain('departments');
        expect(text).toContain('100');
    });

    it('excludeMe принимает только boolean', () => {
        expect(CallFilterInput.safeParse({ excludeMe: true }).success).toBe(true);
        expect(CallFilterInput.safeParse({ excludeMe: 'да' }).success).toBe(false);
    });

    it('toResolveInput переносит employeeIds и excludeMe', () => {
        const out = toResolveInput(CallFilterInput.parse({ employeeIds: ['u1'], excludeMe: true }));
        expect(out.employeeIds).toEqual(['u1']);
        expect(out.excludeMe).toBe(true);
    });
});
