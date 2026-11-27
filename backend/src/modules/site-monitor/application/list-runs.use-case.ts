import { Injectable } from '@nestjs/common';
import { ReportDate } from '../domain/report-date';
import { SiteMonitorAccessPort } from '../domain/ports/site-monitor-access.port';
import { loadReadableActor } from './load-readable-actor';
import { SiteMonitorReportQueryPort } from './ports/site-monitor-report-query.port';
import { SiteMonitorSettings } from './ports/site-monitor-settings.port';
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
        private readonly settings: SiteMonitorSettings,
    ) {}

    async execute(command: ListRunsCommand): Promise<RunListView> {
        await loadReadableActor(this.access, command.userId);
        const limit = checkInt(
            'limit',
            command.limit ?? this.settings.defaultRunsLimit,
            1,
            this.settings.maxPageSize,
        );
        const before = command.before === undefined ? null : ReportDate.parse(command.before).value;
        return this.query.listRuns({ limit, before });
    }
}
