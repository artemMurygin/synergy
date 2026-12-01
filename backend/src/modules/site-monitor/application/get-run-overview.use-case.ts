import { Injectable } from '@nestjs/common';
import { RunNotFoundError } from '../domain/errors';
import { SiteMonitorAccessPort } from '../domain/ports/site-monitor-access.port';
import { loadReadableActor } from './load-readable-actor';
import { SiteMonitorReportQueryPort } from './ports/site-monitor-report-query.port';
import { requirePublishedRun } from './read-params';
import type { RunOverviewView } from './views/site-monitor-report.views';

@Injectable()
export class GetRunOverviewUseCase {
    constructor(
        private readonly access: SiteMonitorAccessPort,
        private readonly query: SiteMonitorReportQueryPort,
    ) {}

    /** `date` — `YYYY-MM-DD` или `latest`. */
    async execute(command: { userId: string; date: string }): Promise<RunOverviewView> {
        await loadReadableActor(this.access, command.userId);
        const run = await requirePublishedRun(this.query, command.date);
        const overview = await this.query.overview(run.runId);
        if (overview === null) throw new RunNotFoundError(command.date);
        return overview;
    }
}
