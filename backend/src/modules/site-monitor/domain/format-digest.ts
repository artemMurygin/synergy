import type { ChangeTagValue } from './change-tag';
import { CHANGE_TAGS } from './change-tag';

export const TELEGRAM_MESSAGE_LIMIT = 4096;
const DESCRIPTION_LIMIT = 200;
const TITLE_LIMIT = 150;
const MAX_CARDS = 3;
/** Шаги сокращения описаний, когда сообщение не помещается в лимит. */
const DESCRIPTION_STEPS = [DESCRIPTION_LIMIT, 100, 50, 0] as const;

const MONTHS = [
    'января',
    'февраля',
    'марта',
    'апреля',
    'мая',
    'июня',
    'июля',
    'августа',
    'сентября',
    'октября',
    'ноября',
    'декабря',
] as const;

export interface DigestOverview {
    /** YYYY-MM-DD. */
    date: string;
    oldDate: string | null;
    pagesChecked: number;
    tabs: {
        changed: { pages: number; cards: number };
        added: number;
        removed: number;
    };
    tags: readonly { tag: ChangeTagValue; cards: number }[];
}

export interface DigestCard {
    title: string;
    summary: string | null;
}

export interface DigestInput {
    overview: DigestOverview;
    /** Первые содержательные карточки отчёта; в сообщение попадут не больше трёх. */
    topCards: readonly DigestCard[];
    reliability: { notDownloaded: number; doubtful: number };
    reportUrl: string;
}

export interface FormatDigestOptions {
    maxLength?: number;
}

function escapeHtml(value: string): string {
    return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

/** «2026-11-26» -> «26 ноября 2026». */
function russianDate(value: string): string {
    const [year, month, day] = value.split('-').map(Number);
    return `${String(day)} ${MONTHS[month - 1]} ${String(year)}`;
}

/** Разделитель тысяч — неразрывный пробел. */
function formatNumber(value: number): string {
    return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

function truncate(value: string, limit: number): string {
    const chars = Array.from(value.trim());
    if (chars.length <= limit) return chars.join('');
    return `${chars
        .slice(0, limit - 1)
        .join('')
        .trimEnd()}…`;
}

function notDownloadedText(count: number): string {
    const lastTwo = count % 100;
    const last = count % 10;
    if (last === 1 && lastTwo !== 11) return `${String(count)} не скачалась`;
    if (last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14))
        return `${String(count)} не скачались`;
    return `${String(count)} не скачалось`;
}

function reliabilityLine(reliability: DigestInput['reliability']): string | null {
    const parts: string[] = [];
    if (reliability.notDownloaded > 0) parts.push(notDownloadedText(reliability.notDownloaded));
    if (reliability.doubtful > 0) parts.push(`${String(reliability.doubtful)} под сомнением`);
    return parts.length === 0 ? null : `Внимание, надёжность: ${parts.join(', ')}`;
}

function hasChanges(overview: DigestOverview): boolean {
    const { added, removed, changed } = overview.tabs;
    return added > 0 || removed > 0 || changed.pages > 0;
}

function render(
    input: DigestInput,
    cards: readonly DigestCard[],
    descriptionLimit: number,
): string {
    const { overview } = input;
    const lines: string[] = [`<b>Монитор сайта: ${russianDate(overview.date)}</b>`];
    if (overview.oldDate !== null) lines.push(`Сравнение с ${russianDate(overview.oldDate)}`);
    lines.push(`Проверено страниц: ${formatNumber(overview.pagesChecked)}`);

    if (!hasChanges(overview)) {
        lines.push('', 'За день изменений не найдено.');
    } else {
        const { added, removed, changed } = overview.tabs;
        lines.push(
            `Новых страниц: ${formatNumber(added)}`,
            `Удалённых страниц: ${formatNumber(removed)}`,
            `Изменённых страниц: ${formatNumber(changed.pages)} (карточек: ${formatNumber(changed.cards)})`,
        );
        const tags = CHANGE_TAGS.flatMap((name) => {
            const found = overview.tags.find((item) => item.tag === name);
            return found !== undefined && found.cards > 0
                ? [`${name}: ${formatNumber(found.cards)}`]
                : [];
        });
        if (tags.length > 0) lines.push('', `Метки: ${tags.join('; ')}`);
        if (cards.length > 0) {
            lines.push('');
            cards.forEach((card, index) => {
                lines.push(
                    `${String(index + 1)}. <b>${escapeHtml(truncate(card.title, TITLE_LIMIT))}</b>`,
                );
                const summary = card.summary?.trim() ?? '';
                if (descriptionLimit > 0 && summary !== '') {
                    lines.push(escapeHtml(truncate(summary, descriptionLimit)));
                }
            });
        }
    }

    const warning = reliabilityLine(input.reliability);
    if (warning !== null) lines.push('', warning);
    lines.push('', `<a href="${escapeHtml(input.reportUrl)}">Открыть отчёт</a>`);
    return lines.join('\n');
}

/**
 * Текст сводки дня для Telegram (HTML). Не длиннее лимита: сначала сокращаются описания карточек,
 * затем убираются сами карточки.
 */
export function formatDigest(input: DigestInput, options: FormatDigestOptions = {}): string {
    const maxLength = options.maxLength ?? TELEGRAM_MESSAGE_LIMIT;
    const cards = input.topCards.slice(0, MAX_CARDS);
    let text = '';
    for (let count = cards.length; count >= 0; count -= 1) {
        const shown = cards.slice(0, count);
        for (const limit of DESCRIPTION_STEPS) {
            text = render(input, shown, limit);
            if (text.length <= maxLength) return text;
        }
    }
    return text;
}
