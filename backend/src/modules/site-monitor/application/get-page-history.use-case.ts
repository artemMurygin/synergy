import { Injectable } from '@nestjs/common';
import { SiteMonitorAccessPort } from '../domain/ports/site-monitor-access.port';
import { SitePath } from '../domain/site-path';
import { loadReadableActor } from './load-readable-actor';
import { SiteMonitorReportQueryPort } from './ports/site-monitor-report-query.port';
import { SiteMonitorSettings } from './ports/site-monitor-settings.port';
import { checkInt, checkPeriod } from './read-params';
import type { PageHistoryItemView } from './views/site-monitor-report.views';

export interface GetPageHistoryCommand {
    userId: string;
    /** Адрес страницы или путь, начинающийся с `/`. */
    path: string;
    from: string;
    to: string;
    limit?: number;
}

/** История одной страницы по дням: попадания в карточки, появление, удаление; для агента (D11). */
@Injectable()
export class GetPageHistoryUseCase {
    constructor(
        private readonly access: SiteMonitorAccessPort,
        private readonly query: SiteMonitorReportQueryPort,
        private readonly settings: SiteMonitorSettings,
    ) {}

    async execute(command: GetPageHistoryCommand): Promise<{ items: PageHistoryItemView[] }> {
        await loadReadableActor(this.access, command.userId);
        const path = SitePath.from(command.path).value;
        const { from, to } = checkPeriod(command.from, command.to, this.settings.maxPeriodDays);
        const limit = checkInt(
            'limit',
            command.limit ?? this.settings.defaultPageSize,
            1,
            this.settings.maxPageSize,
        );
        const items = await this.query.pageHistory({ path, from, to, limit });
        return { items };
    }
}
