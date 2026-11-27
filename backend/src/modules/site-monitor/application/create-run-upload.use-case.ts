import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { MonitorRun } from '../domain/monitor-run';
import { Clock } from '../domain/ports/clock.port';
import { SiteMonitorRunRepositoryPort } from '../domain/ports/site-monitor-run-repository.port';
import { mapMonitorReport } from './map-monitor-report';
import type { MonitorReportInput } from './monitor-report-input';

export interface ExpectedShot {
    cardId: string;
    blockKey: string;
    side: 'old' | 'new';
}

export interface CreateRunUploadResult {
    uploadId: string;
    date: string;
    expectedShots: ExpectedShot[];
}

@Injectable()
export class CreateRunUploadUseCase {
    constructor(
        private readonly runs: SiteMonitorRunRepositoryPort,
        private readonly clock: Clock,
    ) {}

    /** Бросает `InvalidMonitorReportError` при нарушении правил; до записи ничего не меняется. */
    async execute(input: { report: MonitorReportInput }): Promise<CreateRunUploadResult> {
        const mapped = mapMonitorReport(input.report);
        const run = MonitorRun.createUploading({
            id: randomUUID(),
            date: mapped.date,
            oldDate: mapped.oldDate,
            header: mapped.header,
            reliabilitySummary: mapped.reliabilitySummary,
            now: this.clock.now(),
            shots: mapped.shots,
        });
        await this.runs.createDraft(run, mapped.draft);
        return {
            uploadId: run.id,
            date: run.date.value,
            expectedShots: mapped.shots
                .filter((shot) => shot.unavailable === null)
                .map((shot) => ({
                    cardId: shot.cardKey.value,
                    blockKey: shot.blockKey.value,
                    side: shot.side,
                })),
        };
    }
}
