export interface NotComputedFormula {
    cell: string;
    reason: string;
}

export interface ErrorLocations {
    count: number;
    locations: string[];
    omitted: number;
}

export interface RecalcReportInput {
    totalFormulas: number;
    /** Все адреса ячеек по типу ошибки (`#REF!` -> ['Лист!A1', ...]). */
    errors: Readonly<Record<string, readonly string[]>>;
    notComputed?: readonly NotComputedFormula[];
}

/** Итог пересчёта формул xlsx. Статус выводится из числа ошибок. */
export class RecalcReport {
    private constructor(
        readonly status: 'success' | 'errors_found',
        readonly totalFormulas: number,
        readonly totalErrors: number,
        readonly errors: Readonly<Record<string, ErrorLocations>>,
        readonly notComputed: readonly NotComputedFormula[],
    ) {
        Object.freeze(this);
    }

    static of(input: RecalcReportInput, maxLocations: number): RecalcReport {
        const errors: Record<string, ErrorLocations> = {};
        let totalErrors = 0;
        for (const [type, addresses] of Object.entries(input.errors)) {
            if (addresses.length === 0) continue;
            totalErrors += addresses.length;
            errors[type] = {
                count: addresses.length,
                locations: addresses.slice(0, maxLocations),
                omitted: Math.max(addresses.length - maxLocations, 0),
            };
        }
        return new RecalcReport(
            totalErrors === 0 ? 'success' : 'errors_found',
            input.totalFormulas,
            totalErrors,
            errors,
            [...(input.notComputed ?? [])],
        );
    }
}
