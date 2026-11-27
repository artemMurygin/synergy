import { Injectable } from '@nestjs/common';
import { ReportDate } from '../domain/report-date';
import { SiteMonitorAccessPort } from '../domain/ports/site-monitor-access.port';
import { loadReadableActor } from './load-readable-actor';
import { SiteMonitorReportQueryPort } from './ports/site-monitor-report-query.port';
import { checkInt } from './read-params';
import type { RunListView } from './views/site-monitor-report.views';

export interface ListRunsCommand {
    userId: string;
    limit?: number;
    before?: string;
}

@Injectable()
export class ListRunsUseCase {
    constructor(
        private readonly access: SiteMonitorAccessPort,
        private readonly query: SiteMonitorReportQueryPort,
    ) {}

    async execute(command: ListRunsCommand): Promise<RunListView> {
        await loadReadableActor(this.access, command.userId);
        const limit = checkInt('limit', command.limit ?? 30, 1, 100);
        const before = command.before === undefined ? null : ReportDate.parse(command.before).value;
        return this.query.listRuns({ limit, before });
    }
}
