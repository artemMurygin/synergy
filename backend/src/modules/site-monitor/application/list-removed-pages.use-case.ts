import { Injectable } from '@nestjs/common';
import { ArgumentInvalidError } from '../../../shared/errors';
import type { RemovedReason } from '../domain/run-draft';
import { SiteMonitorAccessPort } from '../domain/ports/site-monitor-access.port';
import { loadReadableActor } from './load-readable-actor';
import { SiteMonitorReportQueryPort } from './ports/site-monitor-report-query.port';
import { checkSearch, requirePublishedRun } from './read-params';
import type { RemovedPageFilter, RemovedPagesView } from './views/site-monitor-report.views';

const REASONS: readonly RemovedReason[] = [
    'removed_from_sitemap',
    'http_404',
    'http_410',
    'absent_in_new_snapshot',
];

@Injectable()
export class ListRemovedPagesUseCase {
    constructor(
        private readonly access: SiteMonitorAccessPort,
        private readonly query: SiteMonitorReportQueryPort,
    ) {}

    async execute(command: {
        userId: string;
        date: string;
        section?: string;
        q?: string;
        reason?: string;
    }): Promise<RemovedPagesView> {
        await loadReadableActor(this.access, command.userId);
        const filter: RemovedPageFilter = {};
        if (command.section !== undefined) filter.section = command.section;
        const q = checkSearch(command.q);
        if (q !== undefined) filter.q = q;
        if (command.reason !== undefined) {
            const reason = REASONS.find((candidate) => candidate === command.reason);
            if (reason === undefined) {
                throw new ArgumentInvalidError(`Unknown removal reason: ${command.reason}`);
            }
            filter.reason = reason;
        }
        const run = await requirePublishedRun(this.query, command.date);
        return this.query.listRemovedPages(run.runId, filter);
    }
}
