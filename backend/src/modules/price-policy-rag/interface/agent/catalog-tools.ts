import { tool } from 'langchain';
import type { z } from 'zod';
import type { AgentRunContext } from '../../../../shared/agent-capability';
import type { GetCatalogDetailsUseCase } from '../../application/use-cases/get-catalog-details.use-case';
import type { SearchCatalogUseCase } from '../../application/use-cases/search-catalog.use-case';
import type { CatalogCard } from '../../domain/search/catalog-card';
import type { FacetValue, SearchOutcome } from '../../domain/search/search-outcome';
import { fitDetailsResponse, fitSearchResponse } from './catalog-tool-budget';
import {
    GetDetailsToolInput,
    SearchCatalogToolInput,
    describeDomainError,
    formatValidationError,
    toModelJsonSchema,
    toSearchCatalogInput,
} from './catalog-tool-schemas';

/** Зависимости инструментов агента каталога: только use cases, БД и внешние API недоступны. */
export interface CatalogToolsDeps {
    readonly search: SearchCatalogUseCase;
    readonly details: GetCatalogDetailsUseCase;
    /** `PRICE_POLICY_RAG_CONFIG.maxToolResponseChars`. */
    readonly responseMaxChars: number;
    /** `PRICE_POLICY_RAG_CONFIG.maxDetailsAllResponseChars` - бюджет get_details при fields="all". */
    readonly detailsAllResponseMaxChars: number;
}

export const CATALOG_TOOL_NAMES = ['search_catalog', 'get_details'] as const;

const SEARCH_DESCRIPTION =
    'Поиск программ и курсов каталога по смыслу и условиям. ' +
    'Вход: query (до 500 символов: тема, предметы; необязателен, если есть filters), kind (program|course|any, по умолчанию any), ' +
    'filters {format_group[] (distance|offline|part_time|evening_weekend), organisation[], price_max (руб.), level[] (только программы), admission_base[] (только программы), government_support (только программы), course_kind[] (только курсы)}, ' +
    'sort (relevance|price_asc|title; без query по умолчанию price_asc), limit (1..20, по умолчанию 8). ' +
    'Значения внутри одного фильтра - ИЛИ, разные фильтры - И. Фильтры программ и курсов вместе не задавать. Нужен query или хотя бы один фильтр. ' +
    'Ответ: results (карточки: kind, source_id, title, subtitle, organisation, formats (полные названия), formats_short (короткие подписи групп форм), price, why, у программ ещё details: level, government_support, direction, direction_code, specialization, profile, qualification_diploma, notes, durations, admission_bases, offer_notes), has_more (есть ещё записи), facets (значения для уточнения, по убыванию частоты), relax_hints (при малой выдаче), skipped_kind, degraded, related_courses (подходящие курсы к любому запросу о программах, карточки курсов; показывай их всегда). ' +
    'Пример: {"query":"психология","kind":"program","filters":{"admission_base":["grade11"],"format_group":["distance"]}}.';

const DETAILS_DESCRIPTION =
    'Подробности по найденным программам или курсам. Вход: entity (program|course), ids (1..5 source_id: ПРГ-… или КРС-…), fields ("all" - все разделы одной записи, только при одном id, пустые разделы опускаются; либо 1..10 разделов). ' +
    'Разделы программы: overview, prices, exams, about, disciplines, careers, practice, teachers, advantages, alumni, study_process, graduation, facilities, extra, goals, teaching_career, academic_degree, freshman_kit, qualification, documents. ' +
    'Разделы курса: overview, prices, about, audience, disciplines, practice, teachers, advantages, study_process, goals, alumni, faq, admission_documents, documents. ' +
    'overview возвращается всегда. «нет данных» означает, что в каталоге этого нет. Неизвестные id приходят в not_found. ' +
    'Пример: {"entity":"program","ids":["ПРГ-0012"],"fields":["prices","exams"]}.';

const SKIPPED_NAMES = { program: 'программы', course: 'курсы' } as const;

/** Только значения: количества записей агент не показывает, поэтому и не получает. */
const facetList = (values: readonly FacetValue[]): string[] => values.map((v) => v.value);

function presentCard(card: CatalogCard): Record<string, unknown> {
    return {
        kind: card.kind,
        source_id: card.sourceId,
        title: card.title,
        subtitle: card.subtitle,
        organisation: card.organisation,
        formats: card.formats,
        formats_short: card.formatsShort,
        price: card.price,
        why: card.why,
        ...(card.details ? { details: card.details } : {}),
    };
}

function presentSearch(outcome: SearchOutcome): { results: unknown[] } & Record<string, unknown> {
    const { facets } = outcome;
    return {
        results: outcome.results.map(presentCard),
        ...(outcome.relatedCourses && outcome.relatedCourses.length > 0
            ? { related_courses: outcome.relatedCourses.map(presentCard) }
            : {}),
        has_more: outcome.total > outcome.results.length,
        facets: {
            kind: facetList(facets.kind),
            level: facetList(facets.level),
            format_group: facetList(facets.formatGroup),
            organisation: facetList(facets.organisation),
            course_kind: facetList(facets.courseKind),
        },
        ...(outcome.relaxHints
            ? {
                  relax_hints: {
                      without_filter: outcome.relaxHints.withoutFilter,
                      unknown_values: outcome.relaxHints.unknownValues,
                  },
              }
            : {}),
        ...(outcome.skippedKind
            ? {
                  skipped_kind: `${SKIPPED_NAMES[outcome.skippedKind.kind]} не искались: фильтр ${outcome.skippedKind.filter}`,
              }
            : {}),
        ...(outcome.degraded.length > 0 ? { degraded: outcome.degraded } : {}),
    };
}

/** Ошибка валидации или доменная ошибка уходит модели текстом; неизвестная ошибка пробрасывается. */
function explain(error: unknown): string {
    const text = describeDomainError(error);
    if (text === null) throw error;
    return JSON.stringify({ error: text });
}

const validationText = (error: z.ZodError, schema: z.ZodType): string =>
    JSON.stringify({ error: formatValidationError(error, schema) });

export type CatalogToolName = (typeof CATALOG_TOOL_NAMES)[number];

/** Инструмент каталога без обёртки LangChain: `run` сам проверяет аргументы Zod-схемой и всегда отвечает строкой для модели. */
export interface CatalogToolHandler {
    readonly name: CatalogToolName;
    readonly description: string;
    readonly schema: ReturnType<typeof toModelJsonSchema>;
    run(raw: unknown): Promise<string>;
}

export function createCatalogToolHandlers(
    deps: CatalogToolsDeps,
): Readonly<Record<CatalogToolName, CatalogToolHandler>> {
    return {
        search_catalog: {
            name: 'search_catalog',
            description: SEARCH_DESCRIPTION,
            schema: toModelJsonSchema(SearchCatalogToolInput),
            run: async (raw: unknown): Promise<string> => {
                const parsed = SearchCatalogToolInput.safeParse(raw);
                if (!parsed.success) return validationText(parsed.error, SearchCatalogToolInput);
                try {
                    const outcome = await deps.search.execute(toSearchCatalogInput(parsed.data));
                    return fitSearchResponse(presentSearch(outcome), deps.responseMaxChars);
                } catch (error) {
                    return explain(error);
                }
            },
        },
        get_details: {
            name: 'get_details',
            description: DETAILS_DESCRIPTION,
            schema: toModelJsonSchema(GetDetailsToolInput),
            run: async (raw: unknown): Promise<string> => {
                const parsed = GetDetailsToolInput.safeParse(raw);
                if (!parsed.success) return validationText(parsed.error, GetDetailsToolInput);
                try {
                    const result = await deps.details.execute(parsed.data);
                    return fitDetailsResponse(
                        {
                            records: result.records.map((r) => ({
                                entity: r.entity,
                                source_id: r.id,
                                sections: r.sections,
                            })),
                            not_found: result.notFound,
                        },
                        parsed.data.fields === 'all'
                            ? deps.detailsAllResponseMaxChars
                            : deps.responseMaxChars,
                    );
                } catch (error) {
                    return explain(error);
                }
            },
        },
    };
}

/** Инструменты агента каталога: search_catalog и get_details. */
// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- tool() generics are inferred per tool
export function createCatalogTools(deps: CatalogToolsDeps, _ctx: AgentRunContext) {
    const { search_catalog: search, get_details: details } = createCatalogToolHandlers(deps);
    const searchCatalog = tool(async (raw: unknown) => search.run(raw), {
        name: search.name,
        description: search.description,
        schema: search.schema,
    });
    const getDetails = tool(async (raw: unknown) => details.run(raw), {
        name: details.name,
        description: details.description,
        schema: details.schema,
    });
    return { search_catalog: searchCatalog, get_details: getDetails };
}
