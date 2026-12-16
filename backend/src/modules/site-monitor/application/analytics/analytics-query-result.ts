export type AnalyticsCell = string | number | boolean | null;

/** Результат аналитического запроса; `truncated` — строк больше лимита. */
export interface AnalyticsQueryResult {
    readonly columns: readonly string[];
    readonly rows: readonly (readonly AnalyticsCell[])[];
    readonly rowCount: number;
    readonly truncated: boolean;
}
