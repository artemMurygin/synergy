import { ArgumentInvalidError } from '../../../../shared/errors';
import {
    type Dimension,
    type Measure,
    isDimension,
    isMeasure,
    isMetricMeasure,
    isTagMeasure,
} from './dimensions';

export const AGGREGATION_DEFAULT_LIMIT = 50;
export const AGGREGATION_MAX_LIMIT = 500;
export const AGGREGATION_MAX_GROUP_BY = 2;
export const AGGREGATION_MAX_METRIC_IDS = 50;

export type SortDirection = 'asc' | 'desc';
export interface HavingCondition {
    measure: Measure;
    min?: number;
    max?: number;
}
export interface AggregationSort {
    by: Measure;
    dir: SortDirection;
}

export interface AggregationSpecProps {
    groupBy?: Dimension[];
    measures?: Measure[];
    metricId?: string;
    metricIds?: string[];
    tagId?: string;
    having?: HavingCondition[];
    sort?: AggregationSort;
    limit?: number;
    minCalls?: number;
}

const unsuitable = (detail: string): ArgumentInvalidError =>
    new ArgumentInvalidError(`Неподходящий показатель: ${detail}`);

/** Параметры серверной агрегации; проверяет совместимость группировок и показателей. */
export class AggregationSpec {
    readonly groupBy: readonly Dimension[];
    readonly measures: readonly Measure[];
    readonly metricIds: readonly string[];
    readonly tagId?: string;
    readonly having: readonly HavingCondition[];
    readonly sort: AggregationSort;
    readonly limit: number;
    readonly minCalls: number;

    private constructor(props: AggregationSpecProps) {
        this.groupBy = [...(props.groupBy ?? [])];
        this.measures = [
            ...(props.measures !== undefined && props.measures.length > 0
                ? props.measures
                : ['calls' as Measure]),
        ];
        this.metricIds = [
            ...new Set(props.metricIds ?? (props.metricId === undefined ? [] : [props.metricId])),
        ];
        this.tagId = props.tagId;
        this.having = (props.having ?? []).map((h) => ({ ...h }));
        this.sort = props.sort ? { ...props.sort } : { by: this.measures[0], dir: 'desc' };
        this.limit = props.limit ?? AGGREGATION_DEFAULT_LIMIT;
        this.minCalls = props.minCalls ?? 0;
        Object.freeze(this);
    }

    static create(props: AggregationSpecProps): AggregationSpec {
        AggregationSpec.validate(props);
        return new AggregationSpec(props);
    }

    private static validate(props: AggregationSpecProps): void {
        const groupBy = props.groupBy ?? [];
        if (groupBy.length > AGGREGATION_MAX_GROUP_BY) {
            throw new ArgumentInvalidError(
                `groupBy: не более ${String(AGGREGATION_MAX_GROUP_BY)} измерений, получено ${String(groupBy.length)}`,
            );
        }
        if (new Set(groupBy).size !== groupBy.length) {
            throw new ArgumentInvalidError('groupBy: измерения не должны повторяться');
        }
        for (const d of groupBy) {
            if (!isDimension(d))
                throw new ArgumentInvalidError(`groupBy: неизвестное измерение ${String(d)}`);
        }

        const measures =
            props.measures !== undefined && props.measures.length > 0
                ? props.measures
                : ['calls' as Measure];
        if (new Set(measures).size !== measures.length) {
            throw new ArgumentInvalidError('measures: показатели не должны повторяться');
        }
        for (const m of measures) {
            if (!isMeasure(m))
                throw new ArgumentInvalidError(`measures: неизвестный показатель ${String(m)}`);
        }

        if (props.metricId !== undefined && props.metricIds !== undefined) {
            throw new ArgumentInvalidError('передайте metricId или metricIds, не оба');
        }
        if (props.metricIds !== undefined) {
            if (props.metricIds.length === 0) {
                throw new ArgumentInvalidError('metricIds: набор не должен быть пустым');
            }
            if (props.metricIds.length > AGGREGATION_MAX_METRIC_IDS) {
                throw new ArgumentInvalidError(
                    `metricIds: не более ${String(AGGREGATION_MAX_METRIC_IDS)} показателей, получено ${String(props.metricIds.length)}`,
                );
            }
        }
        const hasMetricScope =
            groupBy.includes('metric') ||
            props.metricId !== undefined ||
            props.metricIds !== undefined;
        const metricMeasure = measures.find(isMetricMeasure);
        if (metricMeasure && !hasMetricScope) {
            throw unsuitable(`${metricMeasure} требует groupBy metric или metricId`);
        }
        if (groupBy.includes('tag') && props.tagId === undefined) {
            throw unsuitable('groupBy tag требует tagId');
        }
        const tagMeasure = measures.find(isTagMeasure);
        if (tagMeasure && props.tagId === undefined) {
            throw unsuitable(`${tagMeasure} требует tagId`);
        }

        for (const h of props.having ?? []) {
            if (!measures.includes(h.measure)) {
                throw unsuitable(`having по ${h.measure}, который не запрошен в measures`);
            }
            if (h.min !== undefined && h.max !== undefined && h.min > h.max) {
                throw new ArgumentInvalidError(
                    `having[${h.measure}]: min (${String(h.min)}) больше max (${String(h.max)})`,
                );
            }
        }
        if (props.sort) {
            if (!measures.includes(props.sort.by)) {
                throw unsuitable(`sort по ${props.sort.by}, который не запрошен в measures`);
            }
            const direction: string = props.sort.dir;
            if (direction !== 'asc' && direction !== 'desc') {
                throw new ArgumentInvalidError('sort.dir: допустимы asc, desc');
            }
        }

        if (props.limit !== undefined) {
            if (
                !Number.isInteger(props.limit) ||
                props.limit < 1 ||
                props.limit > AGGREGATION_MAX_LIMIT
            ) {
                throw new ArgumentInvalidError(
                    `limit: целое от 1 до ${String(AGGREGATION_MAX_LIMIT)}, получено ${String(props.limit)}`,
                );
            }
        }
        if (
            props.minCalls !== undefined &&
            (!Number.isInteger(props.minCalls) || props.minCalls < 0)
        ) {
            throw new ArgumentInvalidError(
                `minCalls: целое >= 0, получено ${String(props.minCalls)}`,
            );
        }
    }
}
