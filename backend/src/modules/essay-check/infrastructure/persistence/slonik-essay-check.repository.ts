import { Injectable } from '@nestjs/common';
import { sql } from 'slonik';
import { z } from 'zod';
import { millisColumn, toTimestampOrNull } from '../../../../database/postgres/sql-time';
import { TransactionRunnerPort } from '../../../../database/postgres/transaction-runner.port';
import { EssayCheck, type EssayCheckProps } from '../../domain/essay-check';
import { EssayCheckResult, REQUIREMENT } from '../../domain/essay-check-result';
import { EssayText } from '../../domain/essay-text';
import { EssayTopic } from '../../domain/essay-topic';
import type { EssayCheckRepository } from '../../domain/ports/essay-check-repository.port';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Error code written when a stale check is failed by the purge job. */
const STALE_ERROR_CODE = 'ESSAY_CHECK_FAILED';

const verdict = z.enum(['Зачет', 'Незачет']);
const itemSchema = z.object({
    name: z.string(),
    description: z.string(),
    comment: z.string(),
    verdict,
});
const resultSchema = z.object({
    verdict: z.enum(['Зачет', 'Незачет']),
    wordCount: z.number(),
    summary: z.string(),
    requirement: itemSchema,
    criteria: z.array(itemSchema),
    recommendations: z.array(z.string()),
});

/**
 * Rows written before the single-requirement format hold `requirements: [...]` and may carry
 * the retired «Не проверялось» verdict. Convert them on read so old checks stay readable.
 */
function normalizeLegacyResult(raw: unknown): unknown {
    if (typeof raw !== 'object' || raw === null) return raw;
    const obj = raw as Record<string, unknown>;
    const fixItem = (value: unknown): unknown => {
        if (typeof value !== 'object' || value === null) return value;
        const it = value as Record<string, unknown>;
        return it.verdict === 'Не проверялось' ? { ...it, verdict: 'Незачет' } : it;
    };
    const criteria = Array.isArray(obj.criteria) ? obj.criteria.map(fixItem) : obj.criteria;
    if ('requirement' in obj || !Array.isArray(obj.requirements)) return { ...obj, criteria };
    const { requirements, ...rest } = obj;
    const legacy = (requirements as unknown[]).map(fixItem);
    const volume =
        legacy.find(
            (it) =>
                (it as { description?: unknown } | null)?.description === REQUIREMENT.description,
        ) ?? legacy[0];
    const requirement =
        typeof volume === 'object' && volume !== null
            ? { ...volume, name: REQUIREMENT.name, description: REQUIREMENT.description }
            : volume;
    return { ...rest, criteria, requirement };
}

const checkRow = z.object({
    id: z.string(),
    status: z.enum(['queued', 'processing', 'done', 'failed']),
    topic: z.string(),
    essay_text: z.string(),
    source: z.enum(['text', 'docx', 'pdf']),
    result: z.unknown(),
    error_code: z.string().nullable(),
    created_at: z.number(),
    started_at: z.number().nullable(),
    completed_at: z.number().nullable(),
    expires_at: z.number(),
});

const COLUMNS = sql.fragment`
    id, status, topic, essay_text, source, result, error_code,
    ${millisColumn('created_at')}, ${millisColumn('started_at')},
    ${millisColumn('completed_at')}, ${millisColumn('expires_at')}`;

const toDateOrNull = (value: number | null): Date | null =>
    value === null ? null : new Date(value);

function toEssayCheck(raw: unknown): EssayCheck {
    const row = checkRow.parse(raw);
    const props: EssayCheckProps = {
        id: row.id,
        status: row.status,
        topic: EssayTopic.create(row.topic),
        essay: EssayText.restore(row.essay_text),
        source: row.source,
        result:
            row.result === null || row.result === undefined
                ? null
                : EssayCheckResult.create(resultSchema.parse(normalizeLegacyResult(row.result))),
        errorCode: row.error_code,
        createdAt: new Date(row.created_at),
        startedAt: toDateOrNull(row.started_at),
        completedAt: toDateOrNull(row.completed_at),
        expiresAt: new Date(row.expires_at),
    };
    return EssayCheck.restore(props);
}

@Injectable()
export class SlonikEssayCheckRepository implements EssayCheckRepository {
    constructor(private readonly transactions: TransactionRunnerPort) {}

    async save(check: EssayCheck): Promise<void> {
        await this.transactions.executor().query(sql.unsafe`
            INSERT INTO synergy_essay_checks
                (id, status, topic, essay_text, source, word_count, result, error_code,
                 created_at, started_at, completed_at, expires_at)
            VALUES (${check.id}, ${check.status}, ${check.topic.value}, ${check.essay.value},
                    ${check.source}, ${check.essay.wordCount}, ${resultJson(check)},
                    ${check.errorCode}, ${sql.timestamp(check.createdAt)},
                    ${toTimestampOrNull(check.startedAt)}, ${toTimestampOrNull(check.completedAt)},
                    ${sql.timestamp(check.expiresAt)})`);
    }

    async findById(id: string): Promise<EssayCheck | null> {
        if (!UUID.test(id)) return null;
        const row = await this.transactions.executor().maybeOne(sql.unsafe`
            SELECT ${COLUMNS} FROM synergy_essay_checks WHERE id = ${id}`);
        return row === null ? null : toEssayCheck(row);
    }

    /** Writes only while the stored check is queued/processing: a finished one is never overwritten. */
    async update(check: EssayCheck): Promise<void> {
        await this.transactions.executor().query(sql.unsafe`
            UPDATE synergy_essay_checks SET
                status = ${check.status},
                result = ${resultJson(check)},
                error_code = ${check.errorCode},
                started_at = ${toTimestampOrNull(check.startedAt)},
                completed_at = ${toTimestampOrNull(check.completedAt)},
                expires_at = ${sql.timestamp(check.expiresAt)}
            WHERE id = ${check.id} AND status IN ('queued', 'processing')`);
    }

    async deleteExpired(now: Date): Promise<number> {
        const result = await this.transactions.executor().query(sql.unsafe`
            DELETE FROM synergy_essay_checks WHERE expires_at <= ${sql.timestamp(now)}`);
        return result.rowCount;
    }

    async failStale(now: Date, staleMinutes: number): Promise<number> {
        const staleBefore = new Date(now.getTime() - staleMinutes * 60_000);
        const result = await this.transactions.executor().query(sql.unsafe`
            UPDATE synergy_essay_checks SET
                status = 'failed',
                result = NULL,
                error_code = ${STALE_ERROR_CODE},
                completed_at = ${sql.timestamp(now)}
            WHERE status IN ('queued', 'processing')
              AND COALESCE(started_at, created_at) < ${sql.timestamp(staleBefore)}`);
        return result.rowCount;
    }
}

function resultJson(check: EssayCheck): ReturnType<typeof sql.jsonb> | null {
    return check.result === null ? null : sql.jsonb(check.result);
}
