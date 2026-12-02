import type { ChangeTagValue } from './change-tag';
import { CHANGE_TAGS } from './change-tag';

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
        changed: { pages: number };
        added: number;
        removed: number;
    };
    tags: readonly { tag: ChangeTagValue; cards: number }[];
}

export interface DigestInput {
    overview: DigestOverview;
    reportUrl: string;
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

function hasChanges(overview: DigestOverview): boolean {
    const { added, removed, changed } = overview.tabs;
    return added > 0 || removed > 0 || changed.pages > 0;
}

/** Текст сводки дня для Telegram (HTML). */
export function formatDigest({ overview, reportUrl }: DigestInput): string {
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
            `Изменённых страниц: ${formatNumber(changed.pages)}`,
        );
        const changeTypes = CHANGE_TAGS.flatMap((name) => {
            const found = overview.tags.find(({ tag }) => tag === name);
            return found !== undefined && found.cards > 0
                ? [`${name}: ${formatNumber(found.cards)}`]
                : [];
        });
        if (changeTypes.length > 0) {
            lines.push('', `По типам изменений: ${changeTypes.join('; ')}`);
        }
    }

    lines.push('', `<a href="${escapeHtml(reportUrl)}">Открыть детальный отчёт</a>`);
    return lines.join('\n');
}
