import type { SourceCell, SourceLink } from '../catalog-source';
import { normalizeEmpty } from './empty-value';

const NO_LINK_STUB = 'нет ссылки в реестре';
const GENERIC_LABELS: ReadonlySet<string> = new Set(['#', 'ссылка', 'link']);

function meaningfulLabel(link: SourceLink, columnLabel: string): string | null {
    const text = normalizeEmpty(link.text);
    if (text === null) return null;
    const lower = text.toLowerCase();
    if (GENERIC_LABELS.has(lower)) return null;
    if (text === link.url) return null;
    if (lower === columnLabel.trim().toLowerCase()) return null;
    return text;
}

/**
 * Правило 9: одна ссылка без значимой подписи -> URL; значимая подпись или несколько
 * ссылок -> строки «подпись: URL»; без ссылок -> текст; заглушка «Нет ссылки в реестре» -> null.
 */
export function formatMaterialLinks(cell: SourceCell, columnLabel: string): string | null {
    const seen = new Set<string>();
    const links = cell.links.filter((link) => {
        if (seen.has(link.url)) return false;
        seen.add(link.url);
        return true;
    });

    if (links.length === 0) {
        const text = normalizeEmpty(cell.value);
        if (text === null || text.toLowerCase() === NO_LINK_STUB) return null;
        return text;
    }

    return links
        .map((link) => {
            const label = meaningfulLabel(link, columnLabel);
            return label === null ? link.url : `${label}: ${link.url}`;
        })
        .join('\n');
}
