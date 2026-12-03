import type { CatalogDictionaries } from '../domain/catalog-dictionaries';
import type { CatalogPlan, CatalogWarning } from '../domain/catalog-plan';
import type { SourceRecord } from '../domain/catalog-source';
import { buildSearchDocuments } from '../domain/search-document';
import { glueShortCourses, type GlueResult } from './glue-short-courses';
import type { IdGenerator } from './id-generator';
import { mapCourses } from './map-courses';
import { mapPrograms } from './map-programs';
import { mapQualificationProjects } from './map-qualification-projects';
import { OrganisationRegistry } from './organisation-registry';

/** Разобранные листы источника (результат parseSheet / parseQualificationSheet). */
export interface ParsedSources {
    readonly programs: {
        readonly records: readonly SourceRecord[];
        readonly unknownColumns: readonly string[];
    };
    readonly courses: {
        readonly records: readonly SourceRecord[];
        readonly unknownColumns: readonly string[];
    };
    readonly qualification: readonly SourceRecord[];
}

export interface BuiltCatalogPlan {
    readonly plan: CatalogPlan;
    /** Группы и расхождения склейки курсов (нужны отчёту). */
    readonly glue: GlueResult;
}

function unknownColumnWarnings(columns: readonly string[]): CatalogWarning[] {
    return columns.map((column) => ({ kind: 'unknown_column', value: column, sourceIds: [] }));
}

/**
 * Собирает план: один реестр организаций на программы и курсы, проекты «Квалификация»,
 * программы, склейка и курсы, поисковые документы. Предупреждения — из всех частей.
 */
export function buildCatalogPlan(
    parsed: ParsedSources,
    ids: IdGenerator,
    dictionaries: CatalogDictionaries,
): BuiltCatalogPlan {
    const organisations = new OrganisationRegistry(ids);
    const projects = mapQualificationProjects(parsed.qualification, ids);
    const programsPart = mapPrograms(
        parsed.programs.records,
        projects.rows,
        ids,
        organisations,
        dictionaries,
    );
    const glue = glueShortCourses(parsed.courses.records);
    const coursesPart = mapCourses(glue.groups, organisations, ids, dictionaries);

    const withoutDocuments: CatalogPlan = {
        organisations: organisations.rows(),
        qualificationProjects: projects.rows,
        programInfos: programsPart.programInfos,
        programs: programsPart.programs,
        programOffers: programsPart.programOffers,
        offerPrices: programsPart.offerPrices,
        programExams: programsPart.programExams,
        courseInfos: [...coursesPart.courseInfos],
        courses: [...coursesPart.courses],
        courseOffers: [...coursesPart.courseOffers],
        coursePrices: [...coursesPart.coursePrices],
        searchDocuments: [],
        warnings: [
            ...unknownColumnWarnings(parsed.programs.unknownColumns),
            ...unknownColumnWarnings(parsed.courses.unknownColumns),
            ...projects.warnings,
            ...programsPart.warnings,
            ...coursesPart.warnings,
            ...organisations.warnings(),
        ],
    };
    const plan: CatalogPlan = {
        ...withoutDocuments,
        searchDocuments: buildSearchDocuments(withoutDocuments, dictionaries),
    };
    return { plan, glue };
}
