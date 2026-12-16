import { tool } from 'langchain';
import type { z } from 'zod';
import { type AgentRunContext, ToolResponseBudget } from '../../../../shared/agent-capability';
import { ArgumentInvalidError } from '../../../../shared/errors';
import { SiteMonitorAccessDeniedError } from '../../application/errors';
import type { ChangeCard, GetChangeCardUseCase } from '../../application/get-change-card.use-case';
import type { GetPageHistoryUseCase } from '../../application/get-page-history.use-case';
import type { GetReliabilityUseCase } from '../../application/get-reliability.use-case';
import type { GetRunOverviewUseCase } from '../../application/get-run-overview.use-case';
import type { ListAddedPagesUseCase } from '../../application/list-added-pages.use-case';
import type { ListRemovedPagesUseCase } from '../../application/list-removed-pages.use-case';
import type { ListRunsUseCase } from '../../application/list-runs.use-case';
import type { RunAnalyticsQueryUseCase } from '../../application/run-analytics-query.use-case';
import type { SearchChangesInPeriodUseCase } from '../../application/search-changes-in-period.use-case';
import { AnalyticsQueryError, CardNotFoundError, RunNotFoundError } from '../../domain/errors';
import { portalReportLink, type PortalReportTarget } from './portal-report-link';
import {
    CARD_PRESENT_LEVELS,
    type LinkBuilder,
    PRESENT_LIMITS,
    presentAddedPages,
    presentCard,
    presentDaySummary,
    presentHistoryEvent,
    presentReliability,
    presentRemovedPages,
    presentRunDay,
    presentSearchItem,
} from './present-site-monitor';
import {
    DaySummaryInput,
    GetCardInput,
    ListDaysInput,
    PageHistoryInput,
    PagesInput,
    ReliabilityInput,
    SearchChangesInput,
    siteMonitorQuerySchema,
    SITE_MONITOR_TOOL_JSON_SCHEMAS,
    formatInputError,
    normalizeSitePage,
} from './site-monitor-tool-schemas';

/** Зависимости инструментов: только use case'ы чтения (они сами проверяют право `site_monitor.read`). */
export interface SiteMonitorToolsDeps {
    readonly listRuns: ListRunsUseCase;
    readonly getRunOverview: GetRunOverviewUseCase;
    readonly searchChanges: SearchChangesInPeriodUseCase;
    readonly getChangeCard: GetChangeCardUseCase;
    readonly listAddedPages: ListAddedPagesUseCase;
    readonly listRemovedPages: ListRemovedPagesUseCase;
    readonly getPageHistory: GetPageHistoryUseCase;
    readonly getReliability: GetReliabilityUseCase;
    readonly runAnalyticsQuery: RunAnalyticsQueryUseCase;
    /** `SiteMonitorDigestSettings.portalUrl`; null — ссылок в ответах нет. */
    readonly portalUrl: string | null;
    /** `SiteMonitorSettings.agentResponseMaxChars`. */
    readonly responseMaxChars: number;
}

export const SITE_MONITOR_TOOL_NAMES = [
    'site_monitor_list_days',
    'site_monitor_day_summary',
    'site_monitor_search_changes',
    'site_monitor_get_card',
    'site_monitor_pages',
    'site_monitor_page_history',
    'site_monitor_reliability',
    'site_monitor_query',
] as const;

const PAGE_HISTORY_HINT = 'Показаны последние события, более ранние не вошли: сузьте период.';

const DEFAULT_PAGES_LIMIT = 30;
const REPORT_DAYS_LIMIT = 100;
const MS_PER_DAY = 86_400_000;

const QUERY_HINT =
    'Показана часть строк: добавь LIMIT, агрегацию или сузь период в запросе. rowCount — число строк до сокращения.';

const HINT = 'Ответ усечён по размеру: сузьте период, раздел или текст.';

const DESCRIPTIONS = {
    list_days:
        'Список дней с опубликованными отчётами монитора synergy.ru: дата, дата снимка для сравнения, число изменённых, новых, удалённых страниц и замечаний надёжности. Вход: before (дни раньше этой даты), limit (1..100). Ответ: items, nextBefore.',
    day_summary:
        'Сводка одного дня монитора synergy.ru: числа по вкладкам, карточки по меткам, крупнейшие разделы, дата снимка для сравнения. Вход: date (YYYY-MM-DD или latest). Если отчёта нет, статус report_not_found.',
    search_changes:
        'Поиск карточек изменений synergy.ru за день или период (до 92 дней; один день: from = to). Вход: from, to, tags[], substantive, section, q (подстрока без учёта регистра, 2..200: название, адреса, описание, строки было/стало; используй основу слова), limit (1..50, по умолчанию 20), cursor. Ответ: items, nextCursor, aggregates (итоги по всем найденным: по дням, меткам, разделам), reportDays (даты отчётов периода), unreliableDays (дни с замечаниями надёжности). Количества бери из aggregates.',
    get_card:
        'Карточка изменения: страницы, мета-теги, блоки со строками было/стало, ссылки, подписи изображений. Вход: date (YYYY-MM-DD), cardId (из search_changes). Снимков нет. Если карточки нет, статус card_not_found.',
    pages: 'Новые или удалённые страницы дня. Вход: date, kind (added|removed), section, q (название или адрес), reason (только removed: removed_from_sitemap, http_404, http_410, absent_in_new_snapshot), limit (1..100, по умолчанию 30). Ответ: items, total, sections, у удалённых reasons.',
    page_history:
        'История одной страницы synergy.ru за период (до 92 дней): дата, событие (изменена, появилась, удалена), метка, описание, причина удаления. Вход: page (https://synergy.ru/media, synergy.ru/media или /media), from, to, limit (1..100, по умолчанию 100; показываются последние события). Ответ: items, reportDays (даты отчётов периода), unreliableDays (дни с замечаниями надёжности), при усечении truncated. Чужие домены не принимаются.',
    reliability:
        'Надёжность проверки дня: не скачанные страницы и страницы под сомнением с причинами, число отфильтрованных изменений. Вход: date (YYYY-MM-DD).',
    query: 'Аналитический SQL-запрос к данным монитора synergy.ru за любой период: подсчёты, рейтинги, сравнения периодов, поиск по тексту изменений (было/стало) за период. Вход: sql — один запрос SELECT (или WITH ... SELECT) к представлениям sm_* из справочника (10..8000 символов). Ответ: columns, rows, rowCount, truncated (строк больше лимита или ответ сокращён по размеру). Ошибка запроса: статус query_error с текстом — исправь запрос и повтори. Для сводки дня, карточки со ссылкой и истории страницы бери другие инструменты.',
} as const;

type Json = Record<string, unknown>;

/** Запас на `truncated`, `hint` и служебные поля при подсчёте размера порции. */
const FIT_MARGIN = 400;
const PAGE_HISTORY_LIMIT_DEFAULT = 100;

const PAGINATION_HINT = 'Показана часть: следующая порция — по nextCursor / nextBefore.';

/** Наибольшее число элементов (не меньше 1), при котором ответ укладывается в предел. */
function fitCount(total: number, sizeOf: (count: number) => number, maxChars: number): number {
    let lo = Math.min(1, total);
    let hi = total;
    while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        if (sizeOf(mid) + FIT_MARGIN <= maxChars) lo = mid;
        else hi = mid - 1;
    }
    return lo;
}

/** Начало следующих суток для даты `YYYY-MM-DD`. */
function nextDay(date: string): string {
    return new Date(Date.parse(date) + MS_PER_DAY).toISOString().slice(0, 10);
}

/** Доменные ошибки становятся статусами для модели; неизвестное пробрасывается. */
function explain(error: unknown, date: string | undefined): Json {
    if (error instanceof SiteMonitorAccessDeniedError) return { status: 'access_denied' };
    if (error instanceof RunNotFoundError) {
        return { status: 'report_not_found', ...(date === undefined ? {} : { date }) };
    }
    if (error instanceof CardNotFoundError) return { status: 'card_not_found' };
    if (error instanceof AnalyticsQueryError) {
        return { status: 'query_error', message: error.message };
    }
    if (error instanceof ArgumentInvalidError) {
        return { status: 'invalid_input', message: error.message };
    }
    throw error;
}

/** Сначала сокращается outside (самая объёмная и наименее важная часть), блоки — только если не помогло. */
function fitCard(
    card: ChangeCard,
    date: string,
    link: LinkBuilder,
    maxChars: number,
): ReturnType<typeof presentCard> {
    for (const blockLevel of CARD_PRESENT_LEVELS) {
        for (const outsideLevel of CARD_PRESENT_LEVELS) {
            const presented = presentCard(card, date, link, blockLevel, outsideLevel);
            if (JSON.stringify(presented).length + FIT_MARGIN <= maxChars) return presented;
        }
    }
    const narrowest = CARD_PRESENT_LEVELS.at(-1);
    return presentCard(card, date, link, narrowest, narrowest);
}

/**
 * Инструменты агента «Монитор сайта»: обёртки над use case'ами чтения. Пользователь берётся только
 * из контекста запуска; право `site_monitor.read` проверяют use case'ы при каждом вызове.
 */
// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- tool() generics are inferred per tool
export function createSiteMonitorTools(deps: SiteMonitorToolsDeps, ctx: AgentRunContext) {
    const userId = ctx.userId;
    const link = (target: PortalReportTarget): string | null =>
        portalReportLink(deps.portalUrl, target);

    /** Даты отчётов периода и дни, где проверка была ненадёжной (есть замечания надёжности). */
    async function periodDays(
        from: string,
        to: string,
    ): Promise<{ reportDays: string[]; unreliableDays: string[] }> {
        const days = await deps.listRuns.execute({
            userId,
            before: nextDay(to),
            limit: REPORT_DAYS_LIMIT,
        });
        const inPeriod = days.items.filter((d) => d.date >= from);
        return {
            reportDays: inPeriod.map((d) => d.date),
            unreliableDays: inPeriod.filter((d) => d.reliabilityIssues > 0).map((d) => d.date),
        };
    }

    /** Разбор входа, выполнение, перевод ошибок и укладка в предел объёма. */
    async function run<S extends z.ZodType>(
        raw: unknown,
        schema: S,
        hint: string,
        execute: (args: z.infer<S>) => Promise<unknown>,
        options: { compact?: boolean } = {},
    ): Promise<string> {
        const parsed = schema.safeParse(raw);
        if (!parsed.success)
            return ToolResponseBudget.fit(
                formatInputError(parsed.error),
                deps.responseMaxChars,
                hint,
            );
        const args = parsed.data;
        const date = (args as { date?: unknown }).date;
        try {
            return ToolResponseBudget.fit(
                await execute(args),
                deps.responseMaxChars,
                hint,
                options,
            );
        } catch (error) {
            return ToolResponseBudget.fit(
                explain(error, typeof date === 'string' ? date : undefined),
                deps.responseMaxChars,
                hint,
            );
        }
    }

    const listDays = tool(
        (raw: unknown) =>
            run(raw, ListDaysInput, HINT, async (args) => {
                let result = await deps.listRuns.execute({ userId, ...args });
                const presented = result.items.map((item) => presentRunDay(item, link));
                const keep = fitCount(
                    presented.length,
                    (k) =>
                        JSON.stringify({
                            items: presented.slice(0, k),
                            nextBefore: result.nextBefore ?? '0000-00-00',
                        }).length,
                    deps.responseMaxChars,
                );
                if (keep >= presented.length) {
                    return { items: presented, nextBefore: result.nextBefore };
                }
                // Порция не влезла: курсор должен стоять после последнего показанного дня.
                result = await deps.listRuns.execute({ userId, ...args, limit: keep });
                return {
                    items: result.items.map((item) => presentRunDay(item, link)),
                    nextBefore: result.nextBefore,
                    truncated: true,
                    hint: PAGINATION_HINT,
                };
            }),
        {
            name: 'site_monitor_list_days',
            description: DESCRIPTIONS.list_days,
            schema: SITE_MONITOR_TOOL_JSON_SCHEMAS.list_days,
        },
    );

    const daySummary = tool(
        (raw: unknown) =>
            run(raw, DaySummaryInput, HINT, async (args) =>
                presentDaySummary(await deps.getRunOverview.execute({ userId, ...args }), link),
            ),
        {
            name: 'site_monitor_day_summary',
            description: DESCRIPTIONS.day_summary,
            schema: SITE_MONITOR_TOOL_JSON_SCHEMAS.day_summary,
        },
    );

    const searchChanges = tool(
        (raw: unknown) =>
            run(raw, SearchChangesInput, HINT, async (args) => {
                let result = await deps.searchChanges.execute({ userId, ...args });
                const days = await periodDays(args.from, args.to);
                const { aggregates } = result;
                const bySection = [...aggregates.bySection].sort((a, b) => b.cards - a.cards);
                const head = {
                    from: args.from,
                    to: args.to,
                    aggregates: {
                        byDate: aggregates.byDate,
                        byTag: aggregates.byTag,
                        bySection: bySection.slice(0, PRESENT_LIMITS.sections),
                        bySectionTotal: bySection.length,
                    },
                    reportDays: days.reportDays,
                    unreliableDays: days.unreliableDays,
                    ...(bySection.length > PRESENT_LIMITS.sections ? { truncated: true } : {}),
                };
                const presented = result.items.map((item) => presentSearchItem(item, link));
                const keep = fitCount(
                    presented.length,
                    (k) =>
                        JSON.stringify({
                            ...head,
                            items: presented.slice(0, k),
                            nextCursor: result.nextCursor ?? 'x'.repeat(120),
                        }).length,
                    deps.responseMaxChars,
                );
                if (keep >= presented.length) {
                    return { ...head, items: presented, nextCursor: result.nextCursor };
                }
                // Порция не влезла: курсор должен стоять после последней показанной карточки.
                result = await deps.searchChanges.execute({ userId, ...args, limit: keep });
                return {
                    ...head,
                    items: result.items.map((item) => presentSearchItem(item, link)),
                    nextCursor: result.nextCursor,
                    truncated: true,
                    hint: PAGINATION_HINT,
                };
            }),
        {
            name: 'site_monitor_search_changes',
            description: DESCRIPTIONS.search_changes,
            schema: SITE_MONITOR_TOOL_JSON_SCHEMAS.search_changes,
        },
    );

    const getCard = tool(
        (raw: unknown) =>
            run(raw, GetCardInput, HINT, async (args) => {
                const card = await deps.getChangeCard.execute({
                    userId,
                    ...args,
                    signShots: false,
                    includeTextLines: true,
                });
                return fitCard(card, args.date, link, deps.responseMaxChars);
            }),
        {
            name: 'site_monitor_get_card',
            description: DESCRIPTIONS.get_card,
            schema: SITE_MONITOR_TOOL_JSON_SCHEMAS.get_card,
        },
    );

    const pages = tool(
        (raw: unknown) =>
            run(raw, PagesInput, HINT, async (args) => {
                const { kind, limit, ...filter } = args;
                const max = limit ?? DEFAULT_PAGES_LIMIT;
                if (kind === 'added') {
                    const { reason: _reason, ...added } = filter;
                    const view = await deps.listAddedPages.execute({ userId, ...added });
                    const presented = presentAddedPages(view, args.date, link);
                    return {
                        ...presented,
                        kind,
                        items: presented.items.slice(0, max),
                        total: view.items.length,
                        ...(view.items.length > max ? { truncated: true } : {}),
                    };
                }
                const view = await deps.listRemovedPages.execute({ userId, ...filter });
                const presented = presentRemovedPages(view, args.date, link);
                return {
                    ...presented,
                    kind,
                    items: presented.items.slice(0, max),
                    total: view.items.length,
                    ...(view.items.length > max ? { truncated: true } : {}),
                };
            }),
        {
            name: 'site_monitor_pages',
            description: DESCRIPTIONS.pages,
            schema: SITE_MONITOR_TOOL_JSON_SCHEMAS.pages,
        },
    );

    const pageHistory = tool(
        (raw: unknown) =>
            run(raw, PageHistoryInput, PAGE_HISTORY_HINT, async (args) => {
                const path = normalizeSitePage(args.page);
                const limit = args.limit ?? PAGE_HISTORY_LIMIT_DEFAULT;
                const result = await deps.getPageHistory.execute({
                    userId,
                    path,
                    from: args.from,
                    to: args.to,
                    limit,
                });
                const days = await periodDays(args.from, args.to);
                const isPartial = result.total > result.items.length;
                return {
                    page: path,
                    from: args.from,
                    to: args.to,
                    items: result.items.map((item) => presentHistoryEvent(item, link)),
                    limit,
                    reportDays: days.reportDays,
                    unreliableDays: days.unreliableDays,
                    ...(isPartial
                        ? { total: result.total, truncated: true, hint: PAGE_HISTORY_HINT }
                        : {}),
                };
            }),
        {
            name: 'site_monitor_page_history',
            description: DESCRIPTIONS.page_history,
            schema: SITE_MONITOR_TOOL_JSON_SCHEMAS.page_history,
        },
    );

    const reliability = tool(
        (raw: unknown) =>
            run(raw, ReliabilityInput, HINT, async (args) =>
                presentReliability(
                    await deps.getReliability.execute({ userId, ...args }),
                    args.date,
                    link,
                ),
            ),
        {
            name: 'site_monitor_reliability',
            description: DESCRIPTIONS.reliability,
            schema: SITE_MONITOR_TOOL_JSON_SCHEMAS.reliability,
        },
    );

    const query = tool(
        (raw: unknown) =>
            run(
                raw,
                siteMonitorQuerySchema,
                QUERY_HINT,
                async (args) => {
                    const result = await deps.runAnalyticsQuery.execute({ userId, sql: args.sql });
                    return {
                        columns: result.columns,
                        rows: result.rows,
                        rowCount: result.rowCount,
                        truncated: result.truncated,
                    };
                },
                { compact: false },
            ),
        {
            name: 'site_monitor_query',
            description: DESCRIPTIONS.query,
            schema: SITE_MONITOR_TOOL_JSON_SCHEMAS.query,
        },
    );

    return {
        siteMonitorListDays: listDays,
        siteMonitorDaySummary: daySummary,
        siteMonitorSearchChanges: searchChanges,
        siteMonitorGetCard: getCard,
        siteMonitorPages: pages,
        siteMonitorPageHistory: pageHistory,
        siteMonitorReliability: reliability,
        siteMonitorQuery: query,
    };
}

export type SiteMonitorTools = ReturnType<typeof createSiteMonitorTools>;
