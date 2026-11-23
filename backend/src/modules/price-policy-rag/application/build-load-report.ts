import {
    CATALOG_TABLE_NAMES,
    type CatalogLoadMode,
    type CatalogPlan,
    type CatalogTableName,
    type CatalogWarning,
    type CatalogWarningKind,
    type TableCounts,
} from '../domain/catalog-plan';
import type { CatalogValidationError } from '../domain/errors';
import type {
    EmbeddingsSummary,
    GlueConflictReport,
    LoadReport,
    PossibleDuplicateReport,
    TableCountReport,
    UnrecognizedGroup,
    UnrecognizedValue,
} from '../domain/load-report';

const MAX_SOURCE_IDS = 10;
const SUMMARY_TOP = 10;

export interface LoadReportInput {
    readonly mode: CatalogLoadMode;
    /** ISO-время начала прогона; по умолчанию — сейчас. */
    readonly startedAt?: string;
    readonly plan: CatalogPlan;
    /** programRows: строки программ с непустым program.id; courseRows: строки курсов; glueGroups: групп склейки. */
    readonly sourceCounts: {
        readonly programRows: number;
        readonly courseRows: number;
        readonly glueGroups: number;
    };
    readonly validation: {
        readonly errors: readonly CatalogValidationError[];
        readonly warnings: readonly CatalogWarning[];
    };
    readonly glue?: {
        readonly conflicts: readonly GlueConflictReport[];
        readonly possibleDuplicates?: readonly PossibleDuplicateReport[];
    };
    readonly written?: TableCounts;
    readonly embeddings?: EmbeddingsSummary;
}

/** Порядок видов нераспознанного в отчёте. */
const KIND_ORDER: readonly CatalogWarningKind[] = [
    'price',
    'level',
    'course_kind',
    'format',
    'direction_code',
    'offer_flag',
    'qualification_link',
    'untitled_program',
    'org_about',
    'unknown_column',
    'other',
];

function plannedCounts(plan: CatalogPlan): Record<CatalogTableName, number> {
    return {
        organisation: plan.organisations.length,
        qualification_project: plan.qualificationProjects.length,
        program_info: plan.programInfos.length,
        programs: plan.programs.length,
        program_offers: plan.programOffers.length,
        offer_prices: plan.offerPrices.length,
        program_exams: plan.programExams.length,
        course_info: plan.courseInfos.length,
        courses: plan.courses.length,
        course_offers: plan.courseOffers.length,
        course_prices: plan.coursePrices.length,
        search_documents: plan.searchDocuments.length,
    };
}

function groupWarnings(warnings: readonly CatalogWarning[]): UnrecognizedGroup[] {
    const byKind = new Map<CatalogWarningKind, Map<string, { count: number; ids: string[] }>>();
    for (const warning of warnings) {
        let values = byKind.get(warning.kind);
        if (!values) {
            values = new Map();
            byKind.set(warning.kind, values);
        }
        let entry = values.get(warning.value);
        if (!entry) {
            entry = { count: 0, ids: [] };
            values.set(warning.value, entry);
        }
        entry.count += 1;
        for (const id of warning.sourceIds) {
            if (entry.ids.length < MAX_SOURCE_IDS && !entry.ids.includes(id)) entry.ids.push(id);
        }
    }
    const groups: UnrecognizedGroup[] = [];
    for (const kind of KIND_ORDER) {
        const values = byKind.get(kind);
        if (!values) continue;
        const list: UnrecognizedValue[] = [...values.entries()]
            .map(([value, entry]) => ({ value, count: entry.count, sourceIds: entry.ids }))
            .sort((a, b) => b.count - a.count);
        groups.push({ kind, total: list.reduce((sum, item) => sum + item.count, 0), values: list });
    }
    return groups;
}

export function buildLoadReport(input: LoadReportInput): LoadReport {
    const planned = plannedCounts(input.plan);
    const tables = Object.fromEntries(
        CATALOG_TABLE_NAMES.map((table): [CatalogTableName, TableCountReport] => [
            table,
            { planned: planned[table], written: input.written ? input.written[table] : null },
        ]),
    ) as Record<CatalogTableName, TableCountReport>;

    const { programRows, courseRows, glueGroups } = input.sourceCounts;
    return {
        mode: input.mode,
        startedAt: input.startedAt ?? new Date().toISOString(),
        tables,
        reconciliation: {
            programs: {
                sourceRows: programRows,
                inPlan: planned.programs,
                diff: planned.programs - programRows,
            },
            courses: {
                sourceRows: courseRows,
                inPlan: planned.courses,
                glueGroups,
                diff: planned.courses - glueGroups,
            },
        },
        unrecognized: groupWarnings(input.validation.warnings),
        glueConflicts: input.glue?.conflicts ?? [],
        possibleDuplicates: input.glue?.possibleDuplicates ?? [],
        errors: input.validation.errors,
        embeddings: input.embeddings ?? null,
    };
}

/** Текст для консоли: таблица счётчиков, сверка, топ-10 нераспознанного по видам, ошибки, эмбеддинги. */
export function formatReportSummary(report: LoadReport): string {
    const lines: string[] = [
        `Режим: ${report.mode}, время: ${report.startedAt}`,
        '',
        'Таблицы (план / записано):',
    ];
    const width = Math.max(...CATALOG_TABLE_NAMES.map((table) => table.length));
    for (const table of CATALOG_TABLE_NAMES) {
        const { planned, written } = report.tables[table];
        lines.push(
            `  ${table.padEnd(width)}  ${String(planned).padStart(6)}  ${written === null ? '-' : String(written)}`,
        );
    }

    const { programs, courses } = report.reconciliation;
    lines.push(
        '',
        'Сверка с источником:',
        `  Программы: в листе ${String(programs.sourceRows)}, в плане ${String(programs.inPlan)}, расхождение ${String(programs.diff)}`,
        `  Курсы: строк в листе ${String(courses.sourceRows)}, групп склейки ${String(courses.glueGroups)}, в плане ${String(courses.inPlan)}, расхождение ${String(courses.diff)}`,
    );

    if (report.unrecognized.length > 0) {
        lines.push('', 'Нераспознанные значения:');
        for (const group of report.unrecognized) {
            lines.push(`  ${group.kind} (${String(group.total)}):`);
            for (const item of group.values.slice(0, SUMMARY_TOP)) {
                lines.push(
                    `    ${item.value} x${String(item.count)} [${item.sourceIds.join(', ')}]`,
                );
            }
            if (group.values.length > SUMMARY_TOP) {
                lines.push(`    ... и ещё ${String(group.values.length - SUMMARY_TOP)}`);
            }
        }
    }

    if (report.glueConflicts.length > 0) {
        lines.push('', `Расхождения склейки курсов: ${String(report.glueConflicts.length)}`);
    }
    if (report.possibleDuplicates.length > 0) {
        lines.push(`Возможные дубли курсов: ${String(report.possibleDuplicates.length)}`);
    }

    if (report.errors.length > 0) {
        lines.push('', `Блокирующие ошибки (${String(report.errors.length)}):`);
        for (const error of report.errors) {
            const ids = error.sourceIds.length > 0 ? ` [${error.sourceIds.join(', ')}]` : '';
            lines.push(`  ${error.message}${ids}`);
        }
    }

    if (report.embeddings) {
        lines.push('', ...formatEmbeddingsSummary(report.embeddings));
    }
    return lines.join('\n');
}

export const EMBEDDINGS_ONLY_HINT = 'досчитайте эмбеддинги через --embeddings-only';

/** Строка итога эмбеддингов; при ошибке — строка ошибки и подсказка про --embeddings-only. */
export function formatEmbeddingsSummary(e: EmbeddingsSummary): string[] {
    const remaining = e.remaining === null ? 'неизвестно' : String(e.remaining);
    const lines = [
        `Эмбеддинги: переиспользовано ${String(e.reused)}, посчитано ${String(e.computed)}, не посчитано ${remaining}, токенов ${String(e.totalTokens)}`,
    ];
    if (e.error !== undefined) lines.push(`  ошибка: ${e.error}`, `  ${EMBEDDINGS_ONLY_HINT}`);
    return lines;
}
