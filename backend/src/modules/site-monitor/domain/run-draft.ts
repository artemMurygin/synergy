import type { ChangeCard } from './change-card';
import { InvalidMonitorReportError } from './errors';

export interface AddedPage {
    url: string;
    title: string;
    path: string;
    section: string;
    lastmod: string | null;
    preview: string | null;
}

export type RemovedReason =
    'removed_from_sitemap' | 'http_404' | 'http_410' | 'absent_in_new_snapshot';

export interface RemovedPage {
    url: string;
    title: string;
    path: string;
    section: string;
    reason: RemovedReason;
}

export interface ReliabilityPage {
    kind: 'not_downloaded' | 'doubtful';
    url: string;
    title: string;
    /** not_downloaded: result / httpStatus; doubtful: reasons. */
    result: string | null;
    httpStatus: number | null;
    reasons: { code: string; text: string }[];
}

export interface RunDraftProps {
    cards: ChangeCard[];
    pagesAdded: AddedPage[];
    pagesRemoved: RemovedPage[];
    reliabilityPages: ReliabilityPage[];
}

/** Полное содержимое прогона из тела приёма; пишется один раз при создании черновика. */
export class RunDraft {
    private constructor(
        readonly cards: readonly ChangeCard[],
        readonly pagesAdded: readonly AddedPage[],
        readonly pagesRemoved: readonly RemovedPage[],
        readonly reliabilityPages: readonly ReliabilityPage[],
    ) {}

    static create(props: RunDraftProps): RunDraft {
        const seen = new Set<string>();
        for (const card of props.cards) {
            if (seen.has(card.key.value)) {
                throw new InvalidMonitorReportError(`Duplicate card key ${card.key.value}`);
            }
            seen.add(card.key.value);
        }
        return new RunDraft(
            [...props.cards],
            [...props.pagesAdded],
            [...props.pagesRemoved],
            [...props.reliabilityPages],
        );
    }
}
