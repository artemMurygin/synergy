import { PRICE_POLICY_RAG_CONFIG } from '../price-policy-rag.config';
import type { FormatGroups } from '../domain/search/format-groups';
import { formatPrice } from '../domain/search/card-price';
import type { CardData, CatalogCard } from '../domain/search/catalog-card';
import { buildProgramCardDetails } from '../domain/search/program-card-details';
import type { CandidateRef } from '../domain/search/rrf';
import { shortFormats } from '../domain/search/short-formats';
import { buildWhyLine } from '../domain/search/why-line';

/** Карточки выдачи в порядке refs; записи без source_id пропускаются. */
export function buildCards(
    refs: readonly CandidateRef[],
    data: readonly CardData[],
    query: string | undefined,
    formatGroups: FormatGroups,
): CatalogCard[] {
    const byId = new Map(data.map((item) => [item.id, item]));
    const cards: CatalogCard[] = [];
    for (const ref of refs) {
        const item = byId.get(ref.id);
        if (item === undefined || item.sourceId === null) continue;
        const details =
            item.kind === 'program' && item.details !== undefined
                ? buildProgramCardDetails(item.details, {
                      notesMaxChars: PRICE_POLICY_RAG_CONFIG.base.cardNotesMaxChars,
                  })
                : undefined;
        cards.push({
            kind: item.kind,
            sourceId: item.sourceId,
            title: item.title,
            subtitle: item.subtitle,
            organisation: item.organisation,
            formats: item.formats,
            formatsShort: shortFormats(
                item.formatItems ?? item.formats.map((name) => ({ code: '', name })),
                formatGroups,
            ),
            price: formatPrice(item.priceMin, item.priceMax, item.kind),
            why: buildWhyLine(item.summary, query),
            ...(details ? { details } : {}),
        });
    }
    return cards;
}
