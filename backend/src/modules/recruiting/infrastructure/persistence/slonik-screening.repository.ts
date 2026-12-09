import { Injectable } from '@nestjs/common';
import { type FragmentSqlToken, sql, UniqueIntegrityConstraintViolationError } from 'slonik';
import { z } from 'zod';
import { millisColumn, toTimestampOrNull } from '../../../../database/postgres/sql-time';
import { TransactionRunnerPort } from '../../../../database/postgres/transaction-runner.port';
import { ActiveScreeningExistsError } from '../../application/errors';
import { ScreeningRepositoryPort } from '../../domain/ports/screening-repository.port';
import { Screening } from '../../domain/screening';
import { ScreeningCounters } from '../../domain/screening-counters';
import { ScreeningCriteria } from '../../domain/screening-criteria';
import { COMPLETED_REASONS, FAILED_CODES, ScreeningOutcome } from '../../domain/screening-outcome';
import { ScreeningPlan, UNBOUNDED_PLAN_LIMITS } from '../../domain/screening-plan';
import { SCREENING_STATUSES } from '../../domain/screening-status';
import { SearchCursor } from '../../domain/search-cursor';
import { SearchParams } from '../../domain/search-params';
import { SheetTarget } from '../../domain/sheet-target';

const ACTIVE_OWNER_INDEX = 'recruiting_screenings_owner_active_idx';

const planJson = z.object({
    title: z.string(),
    search: z.record(z.string(), z.unknown()),
    criteria: z.object({
        mustHave: z.array(z.string()),
        niceToHave: z.array(z.string()),
        dealBreakers: z.array(z.string()),
    }),
    target: z.number().int(),
    maxViewed: z.number().int(),
    sheet: z.object({
        spreadsheetId: z.string(),
        sheetId: z.number().int(),
        sheetTitle: z.string(),
        linkColumn: z.string(),
        summaryColumn: z.string(),
        createHeaders: z.boolean(),
    }),
});

const screeningRow = z.object({
    id: z.string(),
    number: z.number().int(),
    owner_id: z.string(),
    session_id: z.string(),
    plan: planJson,
    status: z.enum(SCREENING_STATUSES),
    outcome_reason: z.enum(COMPLETED_REASONS).nullable(),
    outcome_code: z.enum(FAILED_CODES).nullable(),
    viewed: z.number().int(),
    evaluated: z.number().int(),
    matched: z.number().int(),
    written: z.number().int(),
    next_page: z.number().int(),
    cancel_requested: z.boolean(),
    created_at: z.number(),
    started_at: z.number().nullable(),
    finished_at: z.number().nullable(),
});

const COLUMNS = sql.fragment`
    id, number, owner_id, session_id, plan, status, outcome_reason, outcome_code,
    viewed, evaluated, matched, written, next_page, cancel_requested,
    ${millisColumn('created_at')}, ${millisColumn('started_at')}, ${millisColumn('finished_at')}`;

function serializePlan(plan: ScreeningPlan): string {
    return JSON.stringify({
        title: plan.title,
        search: plan.search.toRecord(),
        criteria: {
            mustHave: [...plan.criteria.mustHave],
            niceToHave: [...plan.criteria.niceToHave],
            dealBreakers: [...plan.criteria.dealBreakers],
        },
        target: plan.target,
        maxViewed: plan.maxViewed,
        sheet: {
            spreadsheetId: plan.sheet.spreadsheetId,
            sheetId: plan.sheet.sheetId,
            sheetTitle: plan.sheet.sheetTitle,
            linkColumn: plan.sheet.linkColumn,
            summaryColumn: plan.sheet.summaryColumn,
            createHeaders: plan.sheet.createHeaders,
        },
    });
}

function outcomeOf(row: z.infer<typeof screeningRow>): ScreeningOutcome | null {
    if (row.status === 'completed' && row.outcome_reason !== null) {
        return ScreeningOutcome.completed(row.outcome_reason);
    }
    if (row.status === 'failed' && row.outcome_code !== null) {
        return ScreeningOutcome.failed(row.outcome_code);
    }
    return row.status === 'cancelled' ? ScreeningOutcome.cancelled() : null;
}

function toScreening(raw: unknown): Screening {
    const row = screeningRow.parse(raw);
    return Screening.restore({
        id: row.id,
        number: row.number,
        ownerId: row.owner_id,
        sessionId: row.session_id,
        plan: ScreeningPlan.create(
            {
                title: row.plan.title,
                search: SearchParams.create(row.plan.search),
                criteria: ScreeningCriteria.create(row.plan.criteria),
                target: row.plan.target,
                maxViewed: row.plan.maxViewed,
                sheet: SheetTarget.create(row.plan.sheet),
            },
            UNBOUNDED_PLAN_LIMITS,
        ),
        status: row.status,
        outcome: outcomeOf(row),
        counters: ScreeningCounters.create({
            viewed: row.viewed,
            evaluated: row.evaluated,
            matched: row.matched,
            written: row.written,
        }),
        cursor: SearchCursor.restore(row.next_page),
        cancelRequested: row.cancel_requested,
        createdAt: new Date(row.created_at),
        startedAt: row.started_at === null ? null : new Date(row.started_at),
        finishedAt: row.finished_at === null ? null : new Date(row.finished_at),
    });
}

@Injectable()
export class SlonikScreeningRepository extends ScreeningRepositoryPort {
    constructor(private readonly transactions: TransactionRunnerPort) {
        super();
    }

    async nextNumber(): Promise<number> {
        const row = await this.transactions.executor().one(sql.unsafe`
            SELECT nextval('recruiting_screening_number_seq')::int AS number`);
        return z.object({ number: z.number().int() }).parse(row).number;
    }

    async insert(screening: Screening): Promise<void> {
        const { counters, outcome } = screening;
        try {
            await this.transactions.executor().query(sql.unsafe`
                INSERT INTO recruiting_screenings
                    (id, number, owner_id, session_id, plan, status, outcome_reason, outcome_code,
                     viewed, evaluated, matched, written, next_page, cancel_requested,
                     created_at, started_at, finished_at)
                VALUES (${screening.id}, ${screening.number}, ${screening.ownerId},
                        ${screening.sessionId}, ${serializePlan(screening.plan)}::jsonb,
                        ${screening.status},
                        ${outcome?.kind === 'completed' ? outcome.reason : null},
                        ${outcome?.kind === 'failed' ? outcome.code : null},
                        ${counters.viewed}, ${counters.evaluated}, ${counters.matched},
                        ${counters.written}, ${screening.cursor.nextPage},
                        ${screening.cancelRequested}, ${sql.timestamp(screening.createdAt)},
                        ${toTimestampOrNull(screening.startedAt)},
                        ${toTimestampOrNull(screening.finishedAt)})`);
        } catch (error: unknown) {
            if (
                error instanceof UniqueIntegrityConstraintViolationError &&
                error.constraint === ACTIVE_OWNER_INDEX
            ) {
                const active = await this.findActiveOwned(screening.ownerId);
                if (active !== null) throw new ActiveScreeningExistsError(active.number);
            }
            throw error;
        }
    }

    async save(screening: Screening): Promise<boolean> {
        return this.update(screening, sql.fragment`status IN ('queued', 'running')`);
    }

    async saveCancelledFromQueued(screening: Screening): Promise<boolean> {
        return this.update(screening, sql.fragment`status = 'queued'`);
    }

    async markCancelRequested(id: string): Promise<boolean> {
        const result = await this.transactions.executor().query(sql.unsafe`
            UPDATE recruiting_screenings SET cancel_requested = true
            WHERE id = ${id} AND status = 'running'`);
        return result.rowCount > 0;
    }

    private async update(screening: Screening, guard: FragmentSqlToken): Promise<boolean> {
        const { counters, outcome } = screening;
        const result = await this.transactions.executor().query(sql.unsafe`
            UPDATE recruiting_screenings SET
                status = ${screening.status},
                outcome_reason = ${outcome?.kind === 'completed' ? outcome.reason : null},
                outcome_code = ${outcome?.kind === 'failed' ? outcome.code : null},
                viewed = ${counters.viewed},
                evaluated = ${counters.evaluated},
                matched = ${counters.matched},
                written = ${counters.written},
                next_page = ${screening.cursor.nextPage},
                cancel_requested = cancel_requested OR ${screening.cancelRequested},
                started_at = ${toTimestampOrNull(screening.startedAt)},
                finished_at = ${toTimestampOrNull(screening.finishedAt)}
            WHERE id = ${screening.id} AND ${guard}`);
        return result.rowCount > 0;
    }

    async findOwned(id: string, ownerId: string): Promise<Screening | null> {
        const row = await this.transactions.executor().maybeOne(sql.unsafe`
            SELECT ${COLUMNS} FROM recruiting_screenings
            WHERE id = ${id} AND owner_id = ${ownerId}`);
        return row === null ? null : toScreening(row);
    }

    async findOwnedByNumber(number: number, ownerId: string): Promise<Screening | null> {
        const row = await this.transactions.executor().maybeOne(sql.unsafe`
            SELECT ${COLUMNS} FROM recruiting_screenings
            WHERE number = ${number} AND owner_id = ${ownerId}`);
        return row === null ? null : toScreening(row);
    }

    async findLatestOwned(ownerId: string): Promise<Screening | null> {
        const row = await this.transactions.executor().maybeOne(sql.unsafe`
            SELECT ${COLUMNS} FROM recruiting_screenings
            WHERE owner_id = ${ownerId} ORDER BY number DESC LIMIT 1`);
        return row === null ? null : toScreening(row);
    }

    async findActiveOwned(ownerId: string): Promise<Screening | null> {
        const row = await this.transactions.executor().maybeOne(sql.unsafe`
            SELECT ${COLUMNS} FROM recruiting_screenings
            WHERE owner_id = ${ownerId} AND status IN ('queued', 'running')`);
        return row === null ? null : toScreening(row);
    }

    async findAllActive(): Promise<Screening[]> {
        const rows = await this.transactions.executor().any(sql.unsafe`
            SELECT ${COLUMNS} FROM recruiting_screenings
            WHERE status IN ('queued', 'running') ORDER BY number`);
        return rows.map(toScreening);
    }

    async findById(id: string): Promise<Screening | null> {
        const row = await this.transactions.executor().maybeOne(sql.unsafe`
            SELECT ${COLUMNS} FROM recruiting_screenings WHERE id = ${id}`);
        return row === null ? null : toScreening(row);
    }
}
