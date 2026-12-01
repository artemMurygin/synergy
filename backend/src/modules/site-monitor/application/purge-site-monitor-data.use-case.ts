import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ShotStoragePort } from '../domain/ports/shot-storage.port';
import { SiteMonitorRunRepositoryPort } from '../domain/ports/site-monitor-run-repository.port';
import { ReportDate } from '../domain/report-date';
import { SiteMonitorSettings } from './ports/site-monitor-settings.port';

export interface PurgeSiteMonitorDataResult {
    draftsDeleted: number;
    supersededDeleted: number;
    runsShotsPurged: number;
}

const MS_PER_HOUR = 3_600_000;

/**
 * Ежедневная очистка: брошенные черновики и вытесненные прогоны удаляются целиком (S3, затем строка),
 * у опубликованных старше срока хранения удаляются снимки, отчёт остаётся.
 * Ошибка одного прогона логируется и не останавливает остальные.
 */
@Injectable()
export class PurgeSiteMonitorDataUseCase {
    constructor(
        private readonly runs: SiteMonitorRunRepositoryPort,
        private readonly storage: ShotStoragePort,
        private readonly settings: SiteMonitorSettings,
        private readonly logger: PinoLogger,
    ) {
        this.logger.setContext(PurgeSiteMonitorDataUseCase.name);
    }

    async execute(input: { now: Date }): Promise<PurgeSiteMonitorDataResult> {
        const { now } = input;
        const config = this.settings;
        const stale = await this.runs.findStale({
            uploadingBefore: new Date(now.getTime() - config.draftTtlHours * MS_PER_HOUR),
            supersededAny: true,
            publishedShotsBefore: ReportDate.parse(now.toISOString().slice(0, 10)).minusDays(
                config.shotRetentionDays,
            ),
        });

        const draftsDeleted = await this.countDone(stale.drafts, (id) => this.deleteRun(id));
        const supersededDeleted = await this.countDone(stale.superseded, (id) =>
            this.deleteRun(id),
        );
        const runsShotsPurged = await this.countDone(stale.expiredShots, (id) =>
            this.purgeShots(id, now),
        );
        return { draftsDeleted, supersededDeleted, runsShotsPurged };
    }

    private async countDone(ids: string[], work: (id: string) => Promise<void>): Promise<number> {
        let done = 0;
        for (const id of ids) {
            try {
                await work(id);
                done += 1;
            } catch (error) {
                this.logger.warn({ err: error, runId: id }, 'Site monitor run purge failed');
            }
        }
        return done;
    }

    private async deleteRun(id: string): Promise<void> {
        await this.storage.deleteRunPrefix(id);
        await this.runs.deleteRun(id);
    }

    private async purgeShots(id: string, now: Date): Promise<void> {
        const run = await this.runs.findById(id);
        if (run === null) return;
        await this.storage.deleteRunPrefix(id);
        run.purgeShots(now);
        await this.runs.save(run);
    }
}
