import { Injectable } from '@nestjs/common';
import { ChangeTag } from '../domain/change-tag';
import { SiteMonitorAccessPort } from '../domain/ports/site-monitor-access.port';
import { loadReadableActor } from './load-readable-actor';
import { SiteMonitorReportQueryPort } from './ports/site-monitor-report-query.port';
import { SiteMonitorSettings } from './ports/site-monitor-settings.port';
import { checkInt, checkSearch, requirePublishedRun } from './read-params';
import type { CardFilter, CardListView } from './views/site-monitor-report.views';

export interface ListChangeCardsCommand {
    userId: string;
    date: string;
    tags?: readonly string[];
    substantive?: boolean;
    section?: string;
    q?: string;
    page?: number;
    pageSize?: number;
}

export type ListChangeCardsResult = CardListView & { page: number; pageSize: number };

@Injectable()
export class ListChangeCardsUseCase {
    constructor(
        private readonly access: SiteMonitorAccessPort,
        private readonly query: SiteMonitorReportQueryPort,
        private readonly settings: SiteMonitorSettings,
    ) {}

    async execute(command: ListChangeCardsCommand): Promise<ListChangeCardsResult> {
        await loadReadableActor(this.access, command.userId);
        const page = checkInt('page', command.page ?? 1, 1, Number.MAX_SAFE_INTEGER);
        const pageSize = checkInt(
            'pageSize',
            command.pageSize ?? this.settings.defaultPageSize,
            1,
            this.settings.maxPageSize,
        );
        const filter: CardFilter = {};
        if (command.tags !== undefined) {
            filter.tags = command.tags.map((tag) => ChangeTag.parse(tag).value);
        }
        if (command.substantive !== undefined) filter.substantive = command.substantive;
        if (command.section !== undefined) filter.section = command.section;
        const q = checkSearch(command.q);
        if (q !== undefined) filter.q = q;

        const run = await requirePublishedRun(this.query, command.date);
        const list = await this.query.listCards(run.runId, filter, { page, pageSize });
        return { ...list, page, pageSize };
    }
}
