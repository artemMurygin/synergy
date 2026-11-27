import { Injectable } from '@nestjs/common';
import { sql } from 'slonik';
import { z } from 'zod';
import { millisColumn, toTimestampOrNull } from '../../../../database/postgres/sql-time';
import { TransactionRunnerPort } from '../../../../database/postgres/transaction-runner.port';
import { DailyDigest, DIGEST_STATUSES } from '../../domain/daily-digest';
import type { DailyDigestRepositoryPort } from '../../domain/ports/daily-digest-repository.port';
import { ReportDate } from '../../domain/report-date';

const digestRow = z.object({
    run_date: z.string(),
    run_id: z.string(),
    status: z.enum(DIGEST_STATUSES),
    reserved_at: z.number().nullable(),
    sent_at: z.number().nullable(),
    telegram_message_id: z.string().nullable(),
    failure_reason: z.string().nullable(),
});

const COLUMNS = sql.fragment`
    run_date::text AS run_date, run_id, status,
    ${millisColumn('reserved_at')}, ${millisColumn('sent_at')},
    telegram_message_id::text AS telegram_message_id, failure_reason`;

const toDateOrNull = (value: number | null): Date | null =>
    value === null ? null : new Date(value);

function toDigest(raw: unknown): DailyDigest {
    const row = digestRow.parse(raw);
    return DailyDigest.restore({
        date: ReportDate.parse(row.run_date),
        runId: row.run_id,
        status: row.status,
        reservedAt: toDateOrNull(row.reserved_at),
        sentAt: toDateOrNull(row.sent_at),
        telegramMessageId:
            row.telegram_message_id === null ? null : BigInt(row.telegram_message_id),
        failureReason: row.failure_reason,
    });
}

@Injectable()
export class SlonikDailyDigestRepository implements DailyDigestRepositoryPort {
    constructor(private readonly transactions: TransactionRunnerPort) {}

    async createIfAbsent(date: ReportDate, runId: string): Promise<void> {
        await this.transactions.executor().query(sql.unsafe`
            INSERT INTO site_monitor_digests (run_date, run_id, status)
            VALUES (${date.value}, ${runId}, 'pending')
            ON CONFLICT (run_date) DO NOTHING`);
    }

    async reserve(date: ReportDate, now: Date, staleBefore: Date): Promise<DailyDigest | null> {
        const row = await this.transactions.executor().maybeOne(sql.unsafe`
            UPDATE site_monitor_digests SET status = 'sending', reserved_at = ${sql.timestamp(now)}
            WHERE run_date = ${date.value}
              AND (status = 'pending'
                   OR (status = 'sending' AND reserved_at < ${sql.timestamp(staleBefore)}))
            RETURNING ${COLUMNS}`);
        return row === null ? null : toDigest(row);
    }

    async find(date: ReportDate): Promise<DailyDigest | null> {
        const row = await this.transactions.executor().maybeOne(sql.unsafe`
            SELECT ${COLUMNS} FROM site_monitor_digests WHERE run_date = ${date.value}`);
        return row === null ? null : toDigest(row);
    }

    async save(digest: DailyDigest): Promise<void> {
        await this.transactions.executor().query(sql.unsafe`
            UPDATE site_monitor_digests SET
                status = ${digest.status},
                reserved_at = ${toTimestampOrNull(digest.reservedAt)},
                sent_at = ${toTimestampOrNull(digest.sentAt)},
                telegram_message_id = ${digest.telegramMessageId?.toString() ?? null},
                failure_reason = ${digest.failureReason}
            WHERE run_date = ${digest.date.value}`);
    }
}
