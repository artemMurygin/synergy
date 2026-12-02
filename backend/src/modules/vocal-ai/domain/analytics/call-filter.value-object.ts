import { ArgumentInvalidError } from '../../../../shared/errors';
import type { EmployeeKey } from './employee-key.value-object';

export const CALL_FILTER_MAX_ARRAY = 50;
/** Раскрытые ключи сотрудников (отделы раскрываются в ключи) и исключённые ключи. */
export const CALL_FILTER_MAX_EMPLOYEE_KEYS = 5000;

export type PeriodBy = 'created' | 'completed' | 'scored';
export type TextScope = 'summaries' | 'metric_reasons' | 'transcript';
export type MetricStatus = 'failed' | 'passed' | 'exception';

export interface NumberRange {
    min?: number;
    max?: number;
}
export interface MetricCondition {
    metricId: string;
    scorePercent?: NumberRange;
    score?: NumberRange;
    status?: MetricStatus;
}
export interface MetricGroupCondition {
    groupId: string;
    scorePercent: NumberRange;
}
export interface TagsCondition {
    anyOf: string[];
    allOf: string[];
    noneOf: string[];
}
export interface FieldsCondition {
    field1?: string[];
    field2?: string[];
    field3?: string[];
    field4?: string[];
    field5?: string[];
    field6?: string[];
    fieldAi?: string[];
}
const FIELD_KEYS = ['field1', 'field2', 'field3', 'field4', 'field5', 'field6', 'fieldAi'] as const;
export interface TextCondition {
    query: string;
    in: TextScope[];
    summaryTypeIds?: string[];
}
export interface PeriodCondition {
    from?: Date;
    to?: Date;
    by: PeriodBy;
}

export interface CallFilterProps {
    projectIds?: string[];
    employeeKeys?: EmployeeKey[];
    excludedEmployeeKeys?: EmployeeKey[];
    period?: { from?: Date; to?: Date; by?: PeriodBy };
    callTypes?: string[];
    durationSeconds?: NumberRange;
    scorePercent?: NumberRange;
    score?: NumberRange;
    problem?: boolean;
    metrics?: MetricCondition[];
    metricGroups?: MetricGroupCondition[];
    tags?: Partial<TagsCondition>;
    fields?: FieldsCondition;
    hasTranscript?: boolean;
    text?: TextCondition;
}

function checkArray(
    name: string,
    values: readonly unknown[] | undefined,
    max = CALL_FILTER_MAX_ARRAY,
): void {
    if (values !== undefined && values.length > max) {
        throw new ArgumentInvalidError(
            `${name}: не более ${String(max)} значений, получено ${String(values.length)}`,
        );
    }
}

function checkRange(name: string, range: NumberRange | undefined): void {
    if (range?.min !== undefined && range.max !== undefined && range.min > range.max) {
        throw new ArgumentInvalidError(
            `${name}: min (${String(range.min)}) больше max (${String(range.max)})`,
        );
    }
}

const PHONE_MIN_DIGITS = 7;
const DATE_NEIGHBOR_SEPARATOR = '[\\-.]';
const DATE_BOUND_BEFORE = `(?<!\\d)(?<!\\d${DATE_NEIGHBOR_SEPARATOR})`;
const DATE_BOUND_AFTER = `(?!\\d)(?!${DATE_NEIGHBOR_SEPARATOR}\\d)`;
const DATE =
    '(?:(?:19|20)\\d{2}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\\d|3[01])|(?:0[1-9]|[12]\\d|3[01])\\.(?:0[1-9]|1[0-2])\\.(?:19|20)\\d{2})';
/** Календарные даты ГГГГ-ММ-ДД и ДД.ММ.ГГГГ и их диапазон через дефис, не слитые с другими цифрами через - или . */
const DATE_PATTERN = new RegExp(
    `${DATE_BOUND_BEFORE}${DATE}(?:-${DATE})?${DATE_BOUND_AFTER}`,
    'gu',
);
/** Разделители между цифрами: пробелы, любые дефисы/тире (\\p{Pd}), минус U+2212, невидимые (\\p{Cf}), точка, скобки, кавычки. */
const PHONE_PATTERN = new RegExp(
    `\\d(?:[\\s\\p{Pd}\\u2212\\p{Cf}.()"'«»“”„‘’]*\\d){${String(PHONE_MIN_DIGITS - 1)},}`,
    'u',
);

/** Похоже ли значение на номер телефона: 7+ цифр подряд (даты не считаются). */
function looksLikePhone(query: string): boolean {
    return PHONE_PATTERN.test(query.replace(DATE_PATTERN, ' # '));
}

/** Разрешённый фильтр звонков (id, не имена). Условия — И, перечисления внутри — ИЛИ. */
export class CallFilter {
    readonly projectIds: readonly string[];
    readonly employeeKeys: readonly EmployeeKey[];
    readonly excludedEmployeeKeys: readonly EmployeeKey[];
    readonly period: PeriodCondition;
    readonly callTypes: readonly string[];
    readonly durationSeconds?: NumberRange;
    readonly scorePercent?: NumberRange;
    readonly score?: NumberRange;
    readonly problem?: boolean;
    readonly metrics: readonly MetricCondition[];
    readonly metricGroups: readonly MetricGroupCondition[];
    readonly tags: TagsCondition;
    readonly fields: FieldsCondition;
    readonly hasTranscript?: boolean;
    readonly text?: TextCondition;

    private constructor(props: CallFilterProps) {
        this.projectIds = [...(props.projectIds ?? [])];
        this.employeeKeys = [...(props.employeeKeys ?? [])];
        this.excludedEmployeeKeys = [...(props.excludedEmployeeKeys ?? [])];
        this.period = {
            from: props.period?.from,
            to: props.period?.to,
            by: props.period?.by ?? 'created',
        };
        this.callTypes = [...(props.callTypes ?? [])];
        this.durationSeconds = props.durationSeconds;
        this.scorePercent = props.scorePercent;
        this.score = props.score;
        this.problem = props.problem;
        this.metrics = [...(props.metrics ?? [])];
        this.metricGroups = [...(props.metricGroups ?? [])];
        this.tags = {
            anyOf: [...(props.tags?.anyOf ?? [])],
            allOf: [...(props.tags?.allOf ?? [])],
            noneOf: [...(props.tags?.noneOf ?? [])],
        };
        this.fields = { ...(props.fields ?? {}) };
        this.hasTranscript = props.hasTranscript;
        this.text = props.text && {
            ...props.text,
            in: [...props.text.in],
        };
        Object.freeze(this);
    }

    static create(props: CallFilterProps): CallFilter {
        CallFilter.validate(props);
        return new CallFilter(props);
    }

    static empty(): CallFilter {
        return new CallFilter({});
    }

    isEmpty(): boolean {
        return (
            this.projectIds.length === 0 &&
            this.employeeKeys.length === 0 &&
            this.excludedEmployeeKeys.length === 0 &&
            this.period.from === undefined &&
            this.period.to === undefined &&
            this.callTypes.length === 0 &&
            this.durationSeconds === undefined &&
            this.scorePercent === undefined &&
            this.score === undefined &&
            this.problem === undefined &&
            this.metrics.length === 0 &&
            this.metricGroups.length === 0 &&
            this.tags.anyOf.length + this.tags.allOf.length + this.tags.noneOf.length === 0 &&
            Object.keys(this.fields).length === 0 &&
            this.hasTranscript === undefined &&
            this.text === undefined
        );
    }

    private static validate(props: CallFilterProps): void {
        checkArray('projectIds', props.projectIds);
        checkArray('employees', props.employeeKeys, CALL_FILTER_MAX_EMPLOYEE_KEYS);
        checkArray('excludedEmployees', props.excludedEmployeeKeys, CALL_FILTER_MAX_EMPLOYEE_KEYS);
        checkArray('callTypes', props.callTypes);
        checkArray('metrics', props.metrics);
        checkArray('metricGroups', props.metricGroups);
        checkArray('tags.anyOf', props.tags?.anyOf);
        checkArray('tags.allOf', props.tags?.allOf);
        checkArray('tags.noneOf', props.tags?.noneOf);
        for (const key of FIELD_KEYS) {
            checkArray(`fields.${key}`, props.fields?.[key]);
        }

        checkRange('durationSeconds', props.durationSeconds);
        checkRange('scorePercent', props.scorePercent);
        checkRange('score', props.score);
        for (const m of props.metrics ?? []) {
            checkRange(`metrics[${m.metricId}].scorePercent`, m.scorePercent);
            checkRange(`metrics[${m.metricId}].score`, m.score);
        }
        for (const g of props.metricGroups ?? []) {
            checkRange(`metricGroups[${g.groupId}].scorePercent`, g.scorePercent);
        }

        const { from, to } = props.period ?? {};
        if (from !== undefined && to !== undefined && from.getTime() >= to.getTime()) {
            throw new ArgumentInvalidError('period: from должен быть раньше to');
        }

        if (props.text !== undefined) {
            if (props.text.query.trim() === '') {
                throw new ArgumentInvalidError('text.query не должен быть пустым');
            }
            if (props.text.in.length === 0) {
                throw new ArgumentInvalidError('text.in не должен быть пустым');
            }
            if (looksLikePhone(props.text.query)) {
                throw new ArgumentInvalidError('поиск по номеру телефона не поддерживается');
            }
            checkArray('text.summaryTypeIds', props.text.summaryTypeIds);
        }

        const noneOf = new Set(props.tags?.noneOf ?? []);
        const overlap = (props.tags?.allOf ?? []).filter((v) => noneOf.has(v));
        if (overlap.length > 0) {
            throw new ArgumentInvalidError(
                `tags: значения ${overlap.join(', ')} одновременно в allOf и noneOf`,
            );
        }
    }
}
