import { vi } from 'vitest';
import { Readable } from 'node:stream';
import type { CommonQueryMethods } from 'slonik';
import { TransactionRunnerPort } from '../../../database/postgres/transaction-runner.port';
import { DomainEventPublisherPort, type DomainEvent } from '../../../shared/ddd';
import type { MonitorRun } from '../domain/monitor-run';
import { Clock } from '../domain/ports/clock.port';
import {
    SiteMonitorRunRepositoryPort,
    type StaleRuns,
    type StaleRunsCriteria,
} from '../domain/ports/site-monitor-run-repository.port';
import { ShotStoragePort } from '../domain/ports/shot-storage.port';
import type { ReportDate } from '../domain/report-date';
import type { RunDraft } from '../domain/run-draft';

export const NOW = new Date('2026-11-26T12:00:00Z');

export class FixedClock extends Clock {
    now(): Date {
        return NOW;
    }
}

export class InMemoryRunRepository extends SiteMonitorRunRepositoryPort {
    readonly runs = new Map<string, MonitorRun>();

    readonly drafts = new Map<string, RunDraft>();

    /** Порядок вызовов `save`: id и статус на момент записи. */
    readonly saves: { id: string; status: string }[] = [];

    failDelete = false;

    async createDraft(run: MonitorRun, draft: RunDraft): Promise<void> {
        this.runs.set(run.id, run);
        this.drafts.set(run.id, draft);
        return Promise.resolve();
    }

    async findById(id: string): Promise<MonitorRun | null> {
        return Promise.resolve(this.runs.get(id) ?? null);
    }

    async findPublishedByDate(date: ReportDate): Promise<MonitorRun | null> {
        const found = [...this.runs.values()].find(
            (run) => run.status === 'published' && run.date.equals(date),
        );
        return Promise.resolve(found ?? null);
    }

    async save(run: MonitorRun): Promise<void> {
        this.runs.set(run.id, run);
        this.saves.push({ id: run.id, status: run.status });
        return Promise.resolve();
    }

    async deleteRun(id: string): Promise<void> {
        if (this.failDelete) return Promise.reject(new Error('delete failed'));
        this.runs.delete(id);
        return Promise.resolve();
    }

    async findStale(_criteria?: StaleRunsCriteria): Promise<StaleRuns> {
        return Promise.resolve({ drafts: [], superseded: [], expiredShots: [] });
    }
}

export class InMemoryShotStorage extends ShotStoragePort {
    readonly objects = new Map<string, Buffer>();

    readonly deletedPrefixes: string[] = [];

    failDelete = false;

    async put(key: string, stream: Readable): Promise<{ sizeBytes: number }> {
        const chunks: Buffer[] = [];
        for await (const chunk of stream) chunks.push(Buffer.from(chunk as Uint8Array));
        const body = Buffer.concat(chunks);
        this.objects.set(key, body);
        return { sizeBytes: body.length };
    }

    async get(key: string): Promise<Readable | null> {
        const body = this.objects.get(key);
        return Promise.resolve(body === undefined ? null : Readable.from(body));
    }

    async deleteRunPrefix(runId: string): Promise<void> {
        if (this.failDelete) return Promise.reject(new Error('storage down'));
        this.deletedPrefixes.push(runId);
        for (const key of [...this.objects.keys()]) {
            if (key.startsWith(`site-monitor/${runId}/`)) this.objects.delete(key);
        }
        return Promise.resolve();
    }
}

export class RecordingEvents extends DomainEventPublisherPort {
    readonly published: DomainEvent[] = [];

    async publish(events: readonly DomainEvent[]): Promise<void> {
        this.published.push(...events);
        return Promise.resolve();
    }
}

/** Выполняет работу сразу; считает фиксации и откаты. */
export class PassthroughTransactions extends TransactionRunnerPort {
    commits = 0;

    rollbacks = 0;

    async run<T>(work: () => Promise<T>): Promise<T> {
        try {
            const result = await work();
            this.commits += 1;
            return result;
        } catch (error) {
            this.rollbacks += 1;
            throw error;
        }
    }

    async savepoint<T>(work: () => Promise<T>): Promise<T> {
        return work();
    }

    executor(): CommonQueryMethods {
        throw new Error('not used in unit tests');
    }

    afterCommit(callback: () => void): void {
        callback();
    }

    isInTransaction(): boolean {
        return false;
    }
}

export function fakeLogger(): { warn: ReturnType<typeof vi.fn>; setContext: () => void } {
    return { warn: vi.fn(), setContext: () => undefined };
}
