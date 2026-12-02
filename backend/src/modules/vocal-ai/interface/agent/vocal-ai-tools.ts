import { tool } from 'langchain';
import { z } from 'zod';
import { type AgentRunContext, ToolResponseBudget } from '../../../../shared/agent-capability';
import type { AggregateCallsUseCase } from '../../application/analytics/aggregate-calls.use-case';
import type { GetCallSectionsUseCase } from '../../application/analytics/get-call-sections.use-case';
import type { LookupReferenceUseCase } from '../../application/analytics/lookup-reference.use-case';
import type { ResolveCallFilterResult } from '../../application/analytics/resolve-call-filter.use-case';
import type { SearchCallsUseCase } from '../../application/analytics/search-calls.use-case';
import type { UnlinkedEmployees } from '../../domain/analytics/unlinked-employees';
import type { AggregateRow, CallSearchItem } from '../../domain/analytics/analytics-results';
import { AnalyticsQueryTimeoutError, CallNotFoundError } from '../../domain/errors';
import { CallId } from '../../domain/value-objects/call-id.value-object';
import {
    AggregateInput,
    GetCallInput,
    LookupInput,
    SearchCallsInput,
    describeDomainError,
    formatValidationError,
    toAggregationSpec,
    toResolveInput,
    toSearchSpec,
    toSectionsSpec,
} from './analytics-tool-schemas';
import { MoscowCalendar } from '../../../../shared/time/moscow-calendar';
import type { ClockPort } from '../../domain/ports/clock.port';
import { buildCallUrl } from './call-url';

/**
 * Deps of the vocal-ai agent tools. There is no field for `VocalAiGatewayPort` here at all:
 * every tool reads the local store through these use cases only.
 */
export interface VocalAiToolsDeps {
    readonly lookupReference: LookupReferenceUseCase;
    readonly aggregateCalls: AggregateCallsUseCase;
    readonly searchCalls: SearchCallsUseCase;
    readonly getCallSections: GetCallSectionsUseCase;
    /** `VocalAiSettings.toolResponseMaxChars`. */
    readonly responseMaxChars: number;
    /** `VocalAiSettings.baseUrl`: основа ссылок на карточку звонка (без обращения к API). */
    readonly webBaseUrl: string;
    readonly clock: ClockPort;
}

export const VOCAL_AI_TOOL_NAMES = [
    'vocal_ai_lookup',
    'vocal_ai_aggregate',
    'vocal_ai_search_calls',
    'vocal_ai_get_call',
    'get_current_time',
] as const;

const TIMEOUT_TEXT =
    'Запрос слишком тяжёлый: сузьте период или фильтр (сотрудник, проект, метрика).';

const FILTER_DESCRIPTION =
    'Фильтр звонков `filter` (все поля необязательны, условия соединяются через И, значения внутри одного условия через ИЛИ; пустой фильтр = все звонки): ' +
    'projectIds[]; employees[] (ФИО или managerId, разрешаются автоматически; при неоднозначности придёт список кандидатов); ' +
    'employeeIds[] (до 50 id сотрудников из оргструктуры; бери их только из поручения роутера или результата инструмента оргструктуры в истории, не подбирай их по ФИО; уволенный принимается, неизвестный id даст not_found); ' +
    'excludeMe (true = не считать звонки пользователя, который задаёт вопрос; кто это, определяется сервером, id не передавай); ' +
    'departments[] (до 100, id или название); employeeIds и employees образуют одну группу, отделы сужают её по И; ' +
    'period {from, to, by: created|completed|scored} (даты YYYY-MM-DD по Москве, to включает весь день); callTypes[]; durationSeconds {min,max}; ' +
    'scorePercent {min,max} (балл звонка в процентах); score {min,max}; problem (проблемный звонок); ' +
    'metrics[] {metricId, scorePercent?, score?, status?: failed|passed|exception}; metricGroups[] {groupId, scorePercent{min,max}}; ' +
    'tags {anyOf, allOf, noneOf: id значений тегов}; fields {field1..field6, fieldAi: string[]}; hasTranscript; ' +
    'text {query, in: summaries|metric_reasons|transcript[], summaryTypeIds?}. Массивы не длиннее 50 (departments до 100), лишние поля отклоняются. ' +
    'В ответе при необходимости есть unlinked: сотрудники по id с причиной (no_email, email_not_in_calls) и число сотрудников отделов без email; при статусе no_linked_employees запрос по звонкам не выполнялся. ' +
    'Неизвестные id и имена сначала найди через vocal_ai_lookup.';

const LOOKUP_DESCRIPTION =
    'Справочник для разрешения имён в id: сотрудники (ФИО, managerId, проекты, число звонков), отделы (число сопоставленных сотрудников), проекты, метрики, группы метрик, теги и их значения, типы саммари, поля подключения. ' +
    'Вход: kind (employee|department|project|metric|metric_group|tag|summary_type|field), query (часть названия, может быть пустой), projectId (необязательно). До 20 записей. ' +
    'Метрики (kind metric) отсортированы по релевантности названия запросу и числу оценок: сначала точное совпадение, затем все слова, затем часть слова; при равенстве выше метрика с большим числом оценок; архивные и метрики без оценок идут после рабочих. ' +
    'Поля метрики: id, name, projectId, projectTitle, groupId, scores (число оценок; 0 = данных нет), archived: "yes" (только у архивных, иначе поля нет). Одноимённые метрики разных проектов приходят отдельными записями. ' +
    'Пример: {"kind":"employee","query":"Иванов"}. Внешний VocalAI API не вызывается.';

const AGGREGATE_DESCRIPTION =
    'Серверная агрегация звонков с группировкой: считай статистику здесь, а не перебором звонков. ' +
    'Вход: filter, groupBy[] (до 2 без повторов: employee, department, project, day, week, month, call_type, metric, metric_group, tag, field1..field6, fieldAi), ' +
    'measures[] (calls, avg_score_pct, min_score_pct, max_score_pct, problem_share, avg_duration, sum_duration; для метрики: metric_avg_score, metric_avg_pct, metric_fail_share, exceptions, exceptions_share; для тега: tag_share), ' +
    'metricId (одна метрика) или metricIds[] (1-50 id; одна и та же метрика в нескольких проектах: показатели считаются по объединению оценок всех указанных метрик; передавай что-то одно из двух, не оба; нужны показателям метрики без groupBy metric; звонок с несколькими метриками набора из одного проекта учитывается в каждой), tagId (нужен groupBy tag и tag_share), having[] {measure,min,max}, sort {by,dir}, limit (по умолчанию 50, максимум 500), minCalls. ' +
    'Ответ: rows, totals (итог по всему набору), totalRows, echo (как понят фильтр), unsupportedProblemRuleProjects. ' +
    `${FILTER_DESCRIPTION} ` +
    'Пример: {"filter":{"period":{"from":"2026-01-01","to":"2026-01-31"}},"groupBy":["employee"],"measures":["calls","avg_score_pct"],"sort":{"by":"avg_score_pct","dir":"asc"},"limit":10}. ' +
    'Пример рейтинга сотрудников по метрике (худшие первыми): {"filter":{"period":{"from":"2026-01-01","to":"2026-01-31"}},"groupBy":["employee"],"measures":["calls","metric_avg_pct","metric_fail_share"],"metricIds":["10753","14067"],"sort":{"by":"metric_avg_pct","dir":"asc"},"minCalls":5,"limit":10}. Внешний VocalAI API не вызывается.';

const SEARCH_DESCRIPTION =
    'Поиск звонков по фильтру с выбором полей и страницей. По умолчанию: id, дата, сотрудник, проект, балл %. ' +
    'Вход: filter, include[] (tags|metrics|groups|summaries), sort {by: date|score, dir}, limit (по умолчанию 20, максимум 100), offset. ' +
    'Ответ: calls, total, echo. У каждого звонка callUrl: ссылка на карточку звонка в VocalAI (null, если ссылку построить нельзя), её и давай пользователю. ' +
    'При filter.text — фрагменты (snippets) из саммари и обоснований метрик; при поиске по transcript у звонка transcriptMatch: true|false (есть ли совпадение в разговоре, без текста). Номера клиентов и текст разговоров не возвращаются; поиск по номеру телефона не поддерживается. ' +
    `${FILTER_DESCRIPTION} ` +
    'Пример: {"filter":{"scorePercent":{"max":50},"text":{"query":"скидка","in":["transcript"]}},"include":["metrics"],"limit":20}. Внешний VocalAI API не вызывается.';

const GET_CALL_DESCRIPTION =
    'Карточка одного звонка по разделам. Вход: callId, sections[] (main|metrics|groups|tags|summaries; по умолчанию main). ' +
    'Ответ содержит callUrl (ссылка на звонок в VocalAI, null, если её нет). Текст разговора в карточку не входит. ' +
    'Пример: {"callId":12345,"sections":["metrics","summaries"]}. Внешний VocalAI API не вызывается.';

const CURRENT_TIME_DESCRIPTION =
    'Текущие дата, время и день недели по Москве и готовые границы периодов (сегодня, вчера, текущая и прошлая неделя с понедельника, текущий и прошлый месяц) в формате YYYY-MM-DD. ' +
    'Вызывай на каждый запрос с относительным периодом («вчера», «на прошлой неделе», «за месяц») и подставляй from/to в period. Входа нет. Пример: {}.';

type Json = Record<string, unknown>;

/** Ключевые слова JSON Schema, которые langchain проверил бы сам и бросил бы исключение. */
const VALIDATION_KEYWORDS = new Set([
    'additionalProperties',
    'maximum',
    'minimum',
    'exclusiveMinimum',
    'exclusiveMaximum',
    'maxItems',
    'minItems',
    'maxLength',
    'minLength',
    'pattern',
    'format',
    'required',
]);

/**
 * Схема для модели без жёсткой проверки на стороне langchain: ошибки входа тул возвращает
 * читаемым текстом сам (zod strict внутри). Ограничения остаются в описании поля.
 */
function loosen(node: unknown): unknown {
    if (Array.isArray(node)) return node.map(loosen);
    if (node === null || typeof node !== 'object') return node;
    const source = node as Json;
    const out: Json = {};
    for (const [key, value] of Object.entries(source)) {
        if (VALIDATION_KEYWORDS.has(key) || key === 'enum') continue;
        out[key] = key === 'properties' ? loosenProperties(value as Json) : loosen(value);
    }
    if (Array.isArray(source.enum)) {
        const hint = `Допустимо: ${source.enum.map(String).join(', ')}`;
        out.description =
            typeof out.description === 'string' ? `${out.description}. ${hint}` : hint;
    }
    return out;
}

function loosenProperties(properties: Json): Json {
    return Object.fromEntries(Object.entries(properties).map(([k, v]) => [k, loosen(v)]));
}

const jsonSchema = (schema: z.ZodType): Json =>
    loosen(z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' })) as Json;

function presentRow(row: AggregateRow): Json {
    return {
        dim: row.dimensions,
        label: row.labels,
        calls: row.calls,
        m: row.measures,
        ...(row.unmatchedCalls === undefined ? {} : { unmatched: row.unmatchedCalls }),
    };
}

function presentCall(item: CallSearchItem, webBaseUrl: string): Json {
    return Object.fromEntries(
        Object.entries({
            id: item.id,
            date: item.callCreatedAt,
            employee: item.employee,
            project: item.projectTitle ?? item.projectId,
            scorePct: item.scorePercent,
            durationSec: item.durationSeconds,
            problem: item.problem,
            callUrl:
                item.projectId === null
                    ? null
                    : buildCallUrl(webBaseUrl, item.spaceId, item.projectId, item.id),
            transcriptMatch: item.transcriptMatch,
            tags: item.tags,
            metrics: item.metrics,
            groups: item.groups,
            summaries: item.summaries,
            snippets: item.snippets,
        }).filter(([, v]) => v !== undefined),
    );
}

function presentUnlinked(unlinked: UnlinkedEmployees): Json {
    return {
        employees: unlinked.employees.map((e) => ({ id: e.id, name: e.name, reason: e.reason })),
        departmentsWithoutEmailCount: unlinked.departmentsWithoutEmailCount,
    };
}

const unlinkedField = (unlinked: UnlinkedEmployees): Json =>
    unlinked.isEmpty() ? {} : { unlinked: presentUnlinked(unlinked) };

/** Ранние ответы резолвера фильтра: текст модели вместо выполнения запроса. */
function presentResolveFailure(result: Exclude<ResolveCallFilterResult, { kind: 'ok' }>): Json {
    switch (result.kind) {
        case 'ambiguous':
            return {
                status: 'ambiguous',
                message: `Имя «${result.name}» неоднозначно, запрос не выполнен. Уточните у пользователя, кого именно он имеет в виду, и повторите с managerId или полным ФИО.`,
                name: result.name,
                candidates: result.candidates.map((c) => ({
                    fullName: c.fullName,
                    managerId: c.managerId,
                    calls: c.calls,
                })),
            };
        case 'not_found':
            return {
                status: 'not_found',
                message: `Не найдено (${result.what}): ${result.values.join(', ')}. Проверьте написание или найдите id через vocal_ai_lookup.`,
                what: result.what,
                values: result.values,
            };
        case 'no_linked_employees':
            return {
                status: 'no_linked_employees',
                message:
                    'Ни один из указанных сотрудников не связан со звонками (нет email или email не встречается в звонках). Запрос по звонкам не выполнялся.',
                unlinked: presentUnlinked(result.unlinked),
            };
        case 'org_structure_missing':
            return {
                status: 'org_structure_missing',
                message:
                    'Оргструктура не загружена: фильтр и группировка по отделам недоступны. Используйте сотрудников или проекты.',
            };
    }
}

/** Domain failures become text for the model; anything unknown is not swallowed. */
function explain(error: unknown): Json {
    if (error instanceof AnalyticsQueryTimeoutError) return { error: TIMEOUT_TEXT };
    if (error instanceof CallNotFoundError) {
        return { error: 'Звонок не найден в локальном хранилище' };
    }
    const domain = describeDomainError(error);
    if (domain !== null) return { error: domain };
    throw error;
}

/**
 * Tools of the vocal-ai agent: read calls and their analytics from the local sync store only;
 * no tool reaches the external VocalAI API. The run context supplies the acting user for `excludeMe`.
 */
// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- tool() generics are inferred per tool
export function createVocalAiTools(deps: VocalAiToolsDeps, ctx: AgentRunContext) {
    const fit = (payload: unknown): string =>
        ToolResponseBudget.fit(payload, deps.responseMaxChars);

    const vocalAiLookup = tool(
        async (raw: unknown) => {
            const parsed = LookupInput.safeParse(raw);
            if (!parsed.success)
                return fit({ error: formatValidationError(parsed.error, LookupInput) });
            try {
                const { kind, query, projectId } = parsed.data;
                const items = await deps.lookupReference.execute(kind, query, projectId);
                return fit({
                    items: items.map((i) => ({ id: i.id, name: i.name, ...(i.extra ?? {}) })),
                    total: items.length,
                    ...(items.length === 0 ? { message: 'Ничего не найдено' } : {}),
                });
            } catch (error) {
                return fit(explain(error));
            }
        },
        {
            name: 'vocal_ai_lookup',
            description: LOOKUP_DESCRIPTION,
            schema: jsonSchema(LookupInput),
        },
    );

    const vocalAiAggregate = tool(
        async (raw: unknown) => {
            const parsed = AggregateInput.safeParse(raw);
            if (!parsed.success) {
                return fit({ error: formatValidationError(parsed.error, AggregateInput) });
            }
            try {
                const spec = toAggregationSpec(parsed.data);
                const result = await deps.aggregateCalls.execute(
                    toResolveInput(parsed.data.filter),
                    spec,
                    ctx.userId,
                );
                if (result.kind !== 'ok') return fit(presentResolveFailure(result));
                return fit({
                    rows: result.rows.map(presentRow),
                    totals: presentRow(result.totals),
                    total: result.totalRows,
                    totalRows: result.totalRows,
                    unsupportedProblemRuleProjects: result.unsupportedProblemRuleProjects,
                    echo: result.echo.toJSON(),
                    ...unlinkedField(result.unlinked),
                });
            } catch (error) {
                return fit(explain(error));
            }
        },
        {
            name: 'vocal_ai_aggregate',
            description: AGGREGATE_DESCRIPTION,
            schema: jsonSchema(AggregateInput),
        },
    );

    const vocalAiSearchCalls = tool(
        async (raw: unknown) => {
            const parsed = SearchCallsInput.safeParse(raw);
            if (!parsed.success) {
                return fit({ error: formatValidationError(parsed.error, SearchCallsInput) });
            }
            try {
                const spec = toSearchSpec(parsed.data);
                const result = await deps.searchCalls.execute(
                    toResolveInput(parsed.data.filter),
                    spec,
                    ctx.userId,
                );
                if (result.kind !== 'ok') return fit(presentResolveFailure(result));
                return fit({
                    calls: result.calls.map((c) => presentCall(c, deps.webBaseUrl)),
                    total: result.total,
                    echo: result.echo.toJSON(),
                    ...unlinkedField(result.unlinked),
                });
            } catch (error) {
                return fit(explain(error));
            }
        },
        {
            name: 'vocal_ai_search_calls',
            description: SEARCH_DESCRIPTION,
            schema: jsonSchema(SearchCallsInput),
        },
    );

    const vocalAiGetCall = tool(
        async (raw: unknown) => {
            const parsed = GetCallInput.safeParse(raw);
            if (!parsed.success)
                return fit({ error: formatValidationError(parsed.error, GetCallInput) });
            try {
                const spec = toSectionsSpec(parsed.data);
                const sections = await deps.getCallSections.execute(
                    new CallId(parsed.data.callId),
                    spec,
                );
                return fit({
                    found: true,
                    callId: sections.callId,
                    callUrl: buildCallUrl(
                        deps.webBaseUrl,
                        sections.spaceId,
                        sections.projectId,
                        sections.callId,
                    ),
                    sections: sections.sections,
                });
            } catch (error) {
                return fit({ found: false, ...explain(error) });
            }
        },
        {
            name: 'vocal_ai_get_call',
            description: GET_CALL_DESCRIPTION,
            schema: jsonSchema(GetCallInput),
        },
    );

    const vocalAiGetCurrentTime = tool(() => fit(new MoscowCalendar(deps.clock.now()).describe()), {
        name: 'get_current_time',
        description: CURRENT_TIME_DESCRIPTION,
        schema: jsonSchema(z.strictObject({})),
    });

    return {
        vocalAiLookup,
        vocalAiAggregate,
        vocalAiSearchCalls,
        vocalAiGetCall,
        vocalAiGetCurrentTime,
    };
}

export type VocalAiTools = ReturnType<typeof createVocalAiTools>;
