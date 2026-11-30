import { Injectable } from '@nestjs/common';
import type { ShotSide, ShotUnavailableReason } from '../domain/block-shot';
import { CardNotFoundError } from '../domain/errors';
import type { LinkPairs } from '../domain/link-pairs';
import { Clock } from '../domain/ports/clock.port';
import { ShotUrlSignerPort } from '../domain/ports/shot-url-signer.port';
import { SiteMonitorAccessPort } from '../domain/ports/site-monitor-access.port';
import { loadReadableActor } from './load-readable-actor';
import { SiteMonitorReportQueryPort } from './ports/site-monitor-report-query.port';
import { SiteMonitorSettings } from './ports/site-monitor-settings.port';
import { requirePublishedRun } from './read-params';
import type { BlockView, CardDetailView, ShotView } from './views/site-monitor-report.views';

export type ShotLink = { url: string; expiresAt: Date } | { unavailable: ShotUnavailableReason };

export interface ChangeCardBlock {
    key: string;
    kind: BlockView['kind'];
    title: string;
    heading: string | null;
    label: string | null;
    text: BlockView['text'];
    lines: number | null;
    preview: string | null;
    links: LinkPairs | null;
    images: unknown;
    /** Строки добавленного / удалённого блока; только при `includeTextLines: true` (для агента). */
    textLines?: unknown;
    /** `null` — сторона не снимается (у added нет old, у removed нет new). */
    shots: { old: ShotLink | null; new: ShotLink | null };
}

export type ChangeCard = Omit<CardDetailView, 'rowId' | 'blocks'> & { blocks: ChangeCardBlock[] };

@Injectable()
export class GetChangeCardUseCase {
    constructor(
        private readonly access: SiteMonitorAccessPort,
        private readonly query: SiteMonitorReportQueryPort,
        private readonly signer: ShotUrlSignerPort,
        private readonly clock: Clock,
        private readonly settings: SiteMonitorSettings,
    ) {}

    /**
     * `signShots: false` — карточка без подписанных ссылок на снимки (все `shots` = `null`):
     * агенту ссылки не нужны, а без `SITE_MONITOR_SHOT_URL_SECRET` вне production подпись падает.
     */
    async execute(command: {
        userId: string;
        date: string;
        cardId: string;
        signShots?: boolean;
        /** Строки добавленных и удалённых блоков (`textLines`); по умолчанию нет. */
        includeTextLines?: boolean;
    }): Promise<ChangeCard> {
        await loadReadableActor(this.access, command.userId);
        const run = await requirePublishedRun(this.query, command.date);
        const card = await this.query.getCard(run.runId, command.cardId);
        if (card === null) throw new CardNotFoundError(command.cardId);

        const expiresAt = new Date(
            this.clock.now().getTime() + this.settings.shotLinkTtlSec * 1000,
        );
        const { rowId, blocks, ...rest } = card;
        const signShots = command.signShots !== false;
        const includeTextLines = command.includeTextLines === true;
        return {
            ...rest,
            blocks: blocks.map((block) => ({
                key: block.key,
                kind: block.kind,
                title: block.title,
                heading: block.heading,
                label: block.label,
                text: block.text,
                lines: block.lines,
                preview: block.preview,
                links: block.links,
                images: block.images,
                ...(includeTextLines ? { textLines: block.textLines } : {}),
                shots: {
                    old: signShots
                        ? this.link(rowId, block.key, 'old', block.shots.old, expiresAt)
                        : null,
                    new: signShots
                        ? this.link(rowId, block.key, 'new', block.shots.new, expiresAt)
                        : null,
                },
            })),
        };
    }

    private link(
        cardRowId: string,
        blockKey: string,
        side: ShotSide,
        shot: ShotView | null,
        expiresAt: Date,
    ): ShotLink | null {
        if (shot === null) return null;
        if (shot.status === 'unavailable') return { unavailable: shot.reason };
        const token = this.signer.sign({ cardRowId, blockKey, side }, expiresAt);
        return { url: `/site-monitor/shots/${encodeURIComponent(token)}`, expiresAt };
    }
}
