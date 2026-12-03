import type { CatalogDictionaries } from '../../domain/catalog-dictionaries';
import type { CatalogLoadMode } from '../../domain/catalog-plan';
import { CatalogValidationFailedError } from '../../domain/errors';
import type { LoadReport } from '../../domain/load-report';
import { type CatalogSourcePort } from '../../domain/ports/catalog-source.port';
import { type CatalogStorePort } from '../../domain/ports/catalog-store.port';
import { buildCatalogPlan } from '../build-catalog-plan';
import { buildLoadReport } from '../build-load-report';
import { generateUuid, type IdGenerator } from '../id-generator';
import { parseQualificationSheet, parseSheet } from '../parse-sheet';
import { COURSES_SHEET, PROGRAMS_SHEET } from '../sheet-specs';
import { validateCatalogPlan } from '../validate-catalog-plan';

export interface LoadCatalogInput {
    readonly mode: Exclude<CatalogLoadMode, 'embeddings-only'>;
    readonly skipEmbeddings: boolean;
    readonly overwriteEdits?: boolean;
    /** Справочники каталога: из БД (readFresh) или из seed для dry-run. */
    readonly dictionaries: CatalogDictionaries;
}

export interface LoadCatalogOptions {
    readonly embeddingModel: string;
    readonly ids?: IdGenerator;
}

/**
 * Загрузка каталога (D2): чтение, разбор, план, валидация, пробный прогон или запись.
 * Эмбеддинги не считает: только сообщает, сколько переиспользовано при записи.
 */
export class LoadCatalogUseCase {
    constructor(
        private readonly source: CatalogSourcePort,
        private readonly store: CatalogStorePort,
        private readonly options: LoadCatalogOptions,
    ) {}

    async execute(input: LoadCatalogInput): Promise<LoadReport> {
        const startedAt = new Date().toISOString();
        const [programsGrid, coursesGrid, qualificationGrid] = await Promise.all([
            this.source.readPrograms(),
            this.source.readCourses(),
            this.source.readQualificationProjects(),
        ]);
        const parsed = {
            programs: parseSheet(programsGrid, PROGRAMS_SHEET),
            courses: parseSheet(coursesGrid, COURSES_SHEET),
            qualification: parseQualificationSheet(qualificationGrid),
        };
        const { plan, glue } = buildCatalogPlan(
            parsed,
            this.options.ids ?? generateUuid,
            input.dictionaries,
        );
        const validation = validateCatalogPlan(plan, input.dictionaries);
        const reportBase = {
            mode: input.mode,
            startedAt,
            plan,
            sourceCounts: {
                programRows: parsed.programs.records.length,
                courseRows: parsed.courses.records.length,
                glueGroups: glue.groups.length,
            },
            validation,
            glue: { conflicts: glue.conflicts },
        };

        if (validation.errors.length > 0) {
            throw new CatalogValidationFailedError(validation.errors, buildLoadReport(reportBase));
        }
        if (input.mode === 'dry-run') return buildLoadReport(reportBase);

        const { written, reusedEmbeddings } = await this.store.writePlan(plan, {
            replace: input.mode === 'replace',
            overwriteEdits: input.overwriteEdits === true,
            embeddingModel: this.options.embeddingModel,
        });
        return buildLoadReport({
            ...reportBase,
            written,
            embeddings: {
                reused: reusedEmbeddings,
                computed: 0,
                remaining: plan.searchDocuments.length - reusedEmbeddings,
                totalTokens: 0,
            },
        });
    }
}
