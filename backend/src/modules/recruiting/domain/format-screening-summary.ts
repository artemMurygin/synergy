import { type ResumeEvaluation } from './resume-evaluation';
import { type Screening } from './screening';
import { type CompletedReason, type FailedCode } from './screening-outcome';

export const SUMMARY_TOP_LIMIT = 5;

const STATUS_LABELS = {
    completed: 'завершена',
    failed: 'остановлена с ошибкой',
    cancelled: 'отменена',
} as const;

const REASON_LABELS: Record<CompletedReason, string> = {
    target_reached: 'цель достигнута',
    limit_reached: 'достигнут предел просмотра',
    exhausted: 'выдача кончилась',
};

const FAILED_LABELS: Record<FailedCode, string> = {
    hh_auth_lost: 'потеряна авторизация hh',
    hh_daily_limit: 'исчерпан дневной лимит поиска hh на сегодня',
    sheet_access_lost: 'нет доступа к таблице или листу',
    internal: 'внутренняя ошибка или повторяющийся временный сбой',
};

export const FAILED_HINTS: Record<FailedCode, string> = {
    hh_auth_lost: 'Что делать: обновите токен hh и запустите отбор заново.',
    hh_daily_limit:
        'Что делать: лимит поиска hh на сегодня исчерпан, записанное сохранено. Повторите завтра.',
    sheet_access_lost:
        'Что делать: верните доступ к таблице (Редактор для сервисного аккаунта) и запустите отбор заново.',
    internal: 'Что делать: повторите запуск позже; записанное сохранено.',
};

export function sheetUrl(screening: Screening): string {
    const { spreadsheetId, sheetId } = screening.plan.sheet;
    return `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit#gid=${String(sheetId)}`;
}

function firstSentence(text: string): string {
    const trimmed = text.trim();
    const match = /^[\s\S]*?[.!?](?=\s|$)/.exec(trimmed);
    return (match?.[0] ?? trimmed).trim();
}

function outcomeLine(screening: Screening): string {
    const outcome = screening.outcome;
    const status = STATUS_LABELS[screening.status as keyof typeof STATUS_LABELS];
    if (outcome?.kind === 'completed') return `${status}, ${REASON_LABELS[outcome.reason]}`;
    if (outcome?.kind === 'failed') return `${status}, ${FAILED_LABELS[outcome.code]}`;
    return status;
}

/** Итоговое сообщение в чат: шаблон без LLM. */
export function formatScreeningSummary(screening: Screening, top: ResumeEvaluation[]): string {
    const { viewed, matched, written } = screening.counters;
    const lines = [
        `Задача №${String(screening.number)} «${screening.plan.title}»: ${outcomeLine(screening)}.`,
        `Просмотрено: ${String(viewed)}, подошло: ${String(matched)}, записано: ${String(written)}.`,
        `Лист: ${sheetUrl(screening)}`,
    ];

    const best = top
        .filter((evaluation) => evaluation.isWritten)
        .sort((a, b) => b.verdict.score - a.verdict.score)
        .slice(0, SUMMARY_TOP_LIMIT);
    if (best.length > 0) {
        lines.push('', 'Лучшие записанные резюме:');
        best.forEach((evaluation, index) => {
            lines.push(
                `${String(index + 1)}. ${evaluation.resumeUrl}, балл ${String(evaluation.verdict.score)}: ${firstSentence(evaluation.verdict.summary)}`,
            );
        });
    }

    if (screening.outcome?.kind === 'failed') {
        lines.push('', FAILED_HINTS[screening.outcome.code]);
    }
    return lines.join('\n');
}

export const ScreeningSummaryFormatter = { format: formatScreeningSummary };
