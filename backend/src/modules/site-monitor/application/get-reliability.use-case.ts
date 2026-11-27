import { Injectable } from '@nestjs/common';
import { RunNotFoundError } from '../domain/errors';
import { SiteMonitorAccessPort } from '../domain/ports/site-monitor-access.port';
import { loadReadableActor } from './load-readable-actor';
import { SiteMonitorReportQueryPort } from './ports/site-monitor-report-query.port';
import { requirePublishedRun } from './read-params';
import type { ReliabilityView } from './views/site-monitor-report.views';

@Injectable()
export class GetReliabilityUseCase {
    constructor(
        private readonly access: SiteMonitorAccessPort,
        private readonly query: SiteMonitorReportQueryPort,
    ) {}

    async execute(command: { userId: string; date: string }): Promise<ReliabilityView> {
        await loadReadableActor(this.access, command.userId);
        const run = await requirePublishedRun(this.query, command.date);
        const view = await this.query.reliability(run.runId);
        if (view === null) throw new RunNotFoundError(command.date);
        return view;
    }
}
