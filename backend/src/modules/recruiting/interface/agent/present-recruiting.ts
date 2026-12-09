import { type ExplainEvaluationResult } from '../../application/explain-evaluation.use-case';
import { type SheetInspection } from '../../application/inspect-sheet.use-case';
import { type SearchPreview } from '../../application/preview-search.use-case';
import { type ScreeningView } from '../../application/screening-view';

const OUTCOME_TEXT = {
    completed: {
        target_reached: 'цель достигнута',
        limit_reached: 'достигнут предел просмотра',
        exhausted: 'выдача кончилась',
    },
    failed: {
        hh_auth_lost: 'потеряна авторизация hh',
        hh_daily_limit: 'исчерпан дневной лимит поиска hh',
        sheet_access_lost: 'нет доступа к таблице или листу',
        internal: 'внутренняя ошибка или повторяющийся временный сбой',
    },
} as const;

export function presentInspection(inspection: SheetInspection): Record<string, unknown> {
    const { target } = inspection;
    return {
        headersFound: inspection.headersFound,
        target: {
            spreadsheetId: target.spreadsheetId,
            sheetId: target.sheetId,
            sheetTitle: target.sheetTitle,
            linkColumn: target.linkColumn,
            summaryColumn: target.summaryColumn,
            createHeaders: target.createHeaders,
        },
    };
}

export function presentPreview(preview: SearchPreview): Record<string, unknown> {
    return { found: preview.found, available: preview.available, samples: preview.samples };
}

function outcomeText(outcome: ScreeningView['outcome']): string | null {
    if (outcome === null) return null;
    if (outcome.kind === 'completed') return OUTCOME_TEXT.completed[outcome.reason];
    if (outcome.kind === 'failed') return OUTCOME_TEXT.failed[outcome.code];
    return 'отменена';
}

export function presentScreening(view: ScreeningView): Record<string, unknown> {
    return {
        number: view.number,
        title: view.title,
        status: view.status,
        outcome: outcomeText(view.outcome),
        counters: view.counters,
        target: view.target,
        maxViewed: view.maxViewed,
        sheetUrl: view.sheetUrl,
    };
}

export function presentExplanation(result: ExplainEvaluationResult): Record<string, unknown> {
    const { verdict } = result;
    return {
        decision: verdict.decision,
        score: verdict.score,
        summary: verdict.summary,
        unverifiable: [...verdict.unverifiable],
        written: result.written,
    };
}
