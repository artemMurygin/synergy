import { Injectable } from '@nestjs/common';
import { SiteMonitorAccessPort } from '../domain/ports/site-monitor-access.port';
import { loadReadableActor } from './load-readable-actor';
import { SiteMonitorReportQueryPort } from './ports/site-monitor-report-query.port';
import { checkSearch, requirePublishedRun } from './read-params';
import type { AddedPageFilter, AddedPagesView } from './views/site-monitor-report.views';

@Injectable()
export class ListAddedPagesUseCase {
    constructor(
        private readonly access: SiteMonitorAccessPort,
        private readonly query: SiteMonitorReportQueryPort,
    ) {}

    async execute(command: {
        userId: string;
        date: string;
        section?: string;
        q?: string;
    }): Promise<AddedPagesView> {
        await loadReadableActor(this.access, command.userId);
        const filter: AddedPageFilter = {};
        if (command.section !== undefined) filter.section = command.section;
        const q = checkSearch(command.q);
        if (q !== undefined) filter.q = q;
        const run = await requirePublishedRun(this.query, command.date);
        return this.query.listAddedPages(run.runId, filter);
    }
}
