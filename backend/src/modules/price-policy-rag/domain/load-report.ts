import type { CatalogLoadMode, CatalogTableName, CatalogWarningKind } from './catalog-plan';
import type { CatalogValidationError } from './errors';

export interface TableCountReport {
    readonly planned: number;
    /** null: запись не выполнялась (пробный прогон или отказ до записи). */
    readonly written: number | null;
}

export interface UnrecognizedValue {
    readonly value: string;
    readonly count: number;
    /** Не больше 10 ID строк источника. */
    readonly sourceIds: readonly string[];
}

export interface UnrecognizedGroup {
    readonly kind: CatalogWarningKind;
    /** Всего вхождений этого вида. */
    readonly total: number;
    readonly values: readonly UnrecognizedValue[];
}

export interface SourceReconciliation {
    readonly sourceRows: number;
    readonly inPlan: number;
    /** inPlan минус ожидаемое по источнику. */
    readonly diff: number;
}

export interface CourseReconciliation extends SourceReconciliation {
    readonly glueGroups: number;
}

export interface GlueConflictReport {
    readonly name: string;
    readonly subgroups: readonly {
        readonly price: string;
        readonly duration: string;
        readonly sourceIds: readonly string[];
    }[];
}

export interface PossibleDuplicateReport {
    readonly name: string;
    readonly sourceIds: readonly string[];
}

export interface EmbeddingsSummary {
    readonly reused: number;
    readonly computed: number;
    /** null: число документов без эмбеддинга посчитать не удалось (например, БД недоступна). */
    readonly remaining: number | null;
    readonly totalTokens: number;
    readonly error?: string;
}

/** Отчёт прогона загрузчика: консольная сводка и JSON-файл строятся из него. */
export interface LoadReport {
    readonly mode: CatalogLoadMode;
    readonly startedAt: string;
    readonly tables: Readonly<Record<CatalogTableName, TableCountReport>>;
    readonly reconciliation: {
        /** Строки программ в листе (с непустым program.id) и программы в плане. */
        readonly programs: SourceReconciliation;
        /** Строки курсов в листе, курсы в плане и группы склейки; diff = курсы минус группы. */
        readonly courses: CourseReconciliation;
    };
    readonly unrecognized: readonly UnrecognizedGroup[];
    readonly glueConflicts: readonly GlueConflictReport[];
    readonly possibleDuplicates: readonly PossibleDuplicateReport[];
    readonly errors: readonly CatalogValidationError[];
    readonly embeddings: EmbeddingsSummary | null;
}
