/** Закрытые списки измерений и показателей аналитики звонков; SQL строится только из них. */
export const DIMENSIONS = [
    'employee',
    'department',
    'project',
    'day',
    'week',
    'month',
    'call_type',
    'field1',
    'field2',
    'field3',
    'field4',
    'field5',
    'field6',
    'fieldAi',
    'metric',
    'metric_group',
    'tag',
] as const;
export type Dimension = (typeof DIMENSIONS)[number];

export const MEASURES = [
    'calls',
    'avg_score_pct',
    'min_score_pct',
    'max_score_pct',
    'problem_share',
    'avg_duration',
    'sum_duration',
    'metric_avg_score',
    'metric_avg_pct',
    'metric_fail_share',
    'exceptions',
    'exceptions_share',
    'tag_share',
] as const;
export type Measure = (typeof MEASURES)[number];

export const METRIC_MEASURES: readonly Measure[] = [
    'metric_avg_score',
    'metric_avg_pct',
    'metric_fail_share',
    'exceptions',
    'exceptions_share',
];
export const TAG_MEASURES: readonly Measure[] = ['tag_share'];

export const isDimension = (value: string): value is Dimension =>
    (DIMENSIONS as readonly string[]).includes(value);
export const isMeasure = (value: string): value is Measure =>
    (MEASURES as readonly string[]).includes(value);
export const isMetricMeasure = (measure: Measure): boolean => METRIC_MEASURES.includes(measure);
export const isTagMeasure = (measure: Measure): boolean => TAG_MEASURES.includes(measure);
