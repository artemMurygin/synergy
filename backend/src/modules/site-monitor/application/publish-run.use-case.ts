import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { TransactionRunnerPort } from '../../../database/postgres/transaction-runner.port';
import { DomainEventPublisherPort } from '../../../shared/ddd';
import { SiteMonitorRunPublishedEvent } from '../contracts/run-published.event';
import { RunNotFoundError } from '../domain/errors';
import type { MonitorRun } from '../domain/monitor-run';
import { Clock } from '../domain/ports/clock.port';
import { ShotStoragePort } from '../domain/ports/shot-storage.port';
import { SiteMonitorRunRepositoryPort } from '../domain/ports/site-monitor-run-repository.port';

export interface PublishRunResult {
    uploadId: string;
    date: string;
    missingShots: number;
}

@Injectable()
export class PublishRunUseCase {
    constructor(
        private readonly runs: SiteMonitorRunRepositoryPort,
        private readonly storage: ShotStoragePort,
        private readonly transactions: TransactionRunnerPort,
        private readonly events: DomainEventPublisherPort,
        private readonly clock: Clock,
        private readonly logger: PinoLogger,
    ) {
        this.logger.setContext(PublishRunUseCase.name);
    }

    /** Идемпотентно для опубликованного прогона; вытесненный публиковать нельзя. */
    async execute(input: { uploadId: string }): Promise<PublishRunResult> {
        const { result, superseded } = await this.transactions.run(() =>
            this.publish(input.uploadId),
        );
        if (superseded !== null) await this.removeSuperseded(superseded);
        return result;
    }

    private async publish(
        uploadId: string,
    ): Promise<{ result: PublishRunResult; superseded: MonitorRun | null }> {
        const run = await this.runs.findById(uploadId, { forUpdate: true });
        if (run === null) throw new RunNotFoundError(uploadId);

        if (run.status === 'published') {
            const { missingShots } = run.publish(this.clock.now());
            return { result: summary(run, missingShots), superseded: null };
        }

        // Пишется раньше нового: на дату действует уникальный индекс одного published.
        const previous = await this.runs.findPublishedByDate(run.date);
        if (previous !== null) {
            previous.supersede();
            await this.runs.save(previous);
        }
        const { missingShots } = run.publish(this.clock.now());
        await this.runs.save(run);
        await this.events.publish([
            new SiteMonitorRunPublishedEvent({
                aggregateId: run.id,
                runId: run.id,
                date: run.date.value,
                firstPublication: previous === null,
            }),
        ]);
        return { result: summary(run, missingShots), superseded: previous };
    }

    /** Лучшим усилием: сначала объекты, затем строки; остаток уберёт ежедневная очистка. */
    private async removeSuperseded(run: MonitorRun): Promise<void> {
        try {
            await this.storage.deleteRunPrefix(run.id);
            await this.runs.deleteRun(run.id);
        } catch (err) {
            this.logger.warn(
                { err, runId: run.id },
                'Removing the superseded site monitor run failed',
            );
        }
    }
}

function summary(run: MonitorRun, missingShots: number): PublishRunResult {
    return { uploadId: run.id, date: run.date.value, missingShots };
}
