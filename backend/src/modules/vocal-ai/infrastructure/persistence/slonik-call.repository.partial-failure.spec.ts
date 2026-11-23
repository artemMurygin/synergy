import { PinoLogger } from 'nestjs-pino';
import type { CommonQueryMethods } from 'slonik';
import { describe, expect, it, vi, type MockInstance } from 'vitest';
import { TransactionRunnerPort } from '../../../../database/postgres/transaction-runner.port';
import { Call } from '../../domain/entities/call.entity';
import { CallGroupScore } from '../../domain/entities/call-group-score.entity';
import { CallMetricScore } from '../../domain/entities/call-metric-score.entity';
import { CallTag } from '../../domain/entities/call-tag.entity';
import { CallTranscript } from '../../domain/entities/call-transcript.entity';
import { CallTranscriptLine } from '../../domain/entities/call-transcript-line.entity';
import { CallCustomFields } from '../../domain/value-objects/call-custom-fields.value-object';
import { CallFileInfo } from '../../domain/value-objects/call-file-info.value-object';
import { CallSpeechStats } from '../../domain/value-objects/call-speech-stats.value-object';
import { CallId } from '../../domain/value-objects/call-id.value-object';
import { CallRepository } from './slonik-call.repository';

/**
 * Fake `TransactionRunnerPort` that runs each `run()` call independently (no real transaction),
 * so a rejection inside one call's work does not affect the others: matches how Postgres commits
 * each `pool.transaction()` call separately.
 */
type QueryFn = (query: { sql?: string }) => Promise<unknown>;

class FakeTransactionRunner extends TransactionRunnerPort {
    readonly executorMock: { query: ReturnType<typeof vi.fn<QueryFn>> } = {
        query: vi.fn<QueryFn>().mockResolvedValue({}),
    };

    runCount = 0;

    async run<T>(work: () => Promise<T>): Promise<T> {
        this.runCount += 1;
        return work();
    }

    async savepoint<T>(work: () => Promise<T>): Promise<T> {
        return work();
    }

    executor(): CommonQueryMethods {
        // CallRepository only calls `query()` on the executor; stubbing the rest of
        // CommonQueryMethods would add no coverage, so the cast is scoped to this fake.
        return this.executorMock as unknown as CommonQueryMethods;
    }

    afterCommit(): void {
        throw new Error('not used by this fake');
    }

    isInTransaction(): boolean {
        return false;
    }
}

function buildCall(callId: number, withChildren = false): Call {
    const call = Call.create({
        callId: new CallId(callId),
        projectId: 'project-1',
        manager: null,
        managerExternalId: null,
        client: null,
        callType: null,
        connectionTitle: null,
        spaceId: null,
        callCreatedAt: null,
        callCompletedAt: null,
        scoredAt: null,
        rescoredAt: null,
        durationSeconds: null,
        mark: null,
        totalScore: null,
        maxScore: null,
        file: new CallFileInfo({
            fileId: null,
            name: null,
            extension: null,
            sizeKb: null,
            durationSeconds: null,
            isDeleted: false,
        }),
        speech: new CallSpeechStats({
            managerSpeed: null,
            managerPart: null,
            clientSpeed: null,
            clientPart: null,
        }),
        emotions: null,
        isTranscription: false,
        isScored: false,
        transcriptionFailedAttempts: 0,
        customFields: CallCustomFields.empty(),
    });
    if (withChildren) {
        call.replaceChildren(
            [
                new CallMetricScore({
                    callId,
                    metricId: '7',
                    metricGroupId: '3',
                    scoreValue: 1,
                    maxScore: 2,
                    isSumScore: false,
                    reason: null,
                    recommendations: null,
                    isException: false,
                    citations: [],
                    editedBy: null,
                    editedAt: null,
                }),
            ],
            [new CallGroupScore({ callId, groupId: '3', scoreSum: 1, scoreSumMax: 2 })],
            [new CallTag({ callId, tagId: '5', tagValueId: '9' })],
            [],
        );
    }
    return call;
}

function buildTranscript(callId: number): CallTranscript {
    return CallTranscript.create({
        callId: new CallId(callId),
        lines: [
            new CallTranscriptLine({
                callId,
                lineId: 501,
                lineIndex: 0,
                speakerName: 'Иван',
                speakerRole: 'manager',
                startTimeSeconds: 0,
                endTimeSeconds: 1,
                text: 'Алло',
            }),
        ],
    });
}

function sqlOf(call: [{ sql?: string }]): string {
    return call[0].sql ?? '';
}

function createRepository(): {
    transactions: FakeTransactionRunner;
    repository: CallRepository;
    errorSpy: MockInstance;
} {
    const transactions = new FakeTransactionRunner();
    const logger = new PinoLogger({ pinoHttp: { level: 'silent' } });
    const errorSpy = vi.spyOn(logger, 'error');
    return { transactions, repository: new CallRepository(transactions, logger), errorSpy };
}

describe('CallRepository.saveFromList: частичный сбой записи', () => {
    it('сохраняет остальные звонки и возвращает callId несохранённых, когда один звонок падает на вставке', async () => {
        const { transactions, repository, errorSpy } = createRepository();

        const callIds = [1, 2, 3];
        let callIndex = -1;
        transactions.executorMock.query.mockImplementation((query: { sql?: string }) => {
            const sqlText: string = query.sql ?? '';
            if (sqlText.includes('INSERT INTO vocal_ai_calls')) {
                callIndex += 1;
                if (callIds[callIndex] === 2) {
                    throw new Error('constraint violation on call 2');
                }
            }
            return Promise.resolve({});
        });

        const failedCallIds = await repository.saveFromList(callIds.map((id) => buildCall(id)));

        expect(failedCallIds.map((callId) => callId.value)).toEqual([2]);
        expect(errorSpy).toHaveBeenCalledTimes(1);
        expect(errorSpy).toHaveBeenCalledWith(
            expect.objectContaining({ callId: 2 }),
            expect.any(String),
        );
        const insertCallsAttempted = transactions.executorMock.query.mock.calls.filter((call) =>
            sqlOf(call).includes('INSERT INTO vocal_ai_calls'),
        );
        expect(insertCallsAttempted).toHaveLength(3);
        expect(transactions.runCount).toBe(3);
    });

    it('не пишет транскрипцию, баллы по группам и detail_synced_at', async () => {
        const { transactions, repository } = createRepository();

        await repository.saveFromList([buildCall(1, true)]);

        const statements = transactions.executorMock.query.mock.calls.map(sqlOf);
        expect(statements.some((text) => text.includes('vocal_ai_call_transcript_lines'))).toBe(
            false,
        );
        expect(statements.some((text) => text.includes('vocal_ai_call_group_scores'))).toBe(false);
        expect(statements.some((text) => text.includes('detail_synced_at'))).toBe(false);
    });

    it('заводит справочники из данных звонка, перезаписывая только заглушку-id', async () => {
        const { transactions, repository } = createRepository();

        await repository.saveFromList([buildCall(1, true)]);

        const ensures = transactions.executorMock.query.mock.calls
            .map(sqlOf)
            .filter((text) =>
                /INSERT INTO vocal_ai_(metric_groups|metrics|tags|tag_values)\b/.test(text),
            );
        expect(ensures).toHaveLength(4);
        for (const text of ensures) {
            expect(text).toMatch(/ON CONFLICT \(\w+\) DO UPDATE SET (\w+) = EXCLUDED\.\1\s+WHERE/);
            expect(text).toContain('::text');
        }
    });

    it('возвращает пустой список для пустого входа', async () => {
        const { repository } = createRepository();
        await expect(repository.saveFromList([])).resolves.toEqual([]);
    });
});

describe('CallRepository.saveDetail: одна транзакция', () => {
    it('пишет карточку, баллы групп, транскрипцию и detail_synced_at в одном run()', async () => {
        const { transactions, repository } = createRepository();
        const call = buildCall(1, true);
        call.markDetailSynced(new Date('2026-02-01T00:00:00Z'), call.currentDetailVersion);

        await repository.saveDetail(call, buildTranscript(1));

        expect(transactions.runCount).toBe(1);
        const statements = transactions.executorMock.query.mock.calls.map(sqlOf);
        expect(
            statements.some((text) => text.includes('INSERT INTO vocal_ai_call_group_scores')),
        ).toBe(true);
        expect(
            statements.some((text) => text.includes('INSERT INTO vocal_ai_call_transcript_lines')),
        ).toBe(true);
        expect(statements.some((text) => text.includes('detail_synced_at'))).toBe(true);
    });

    it('пробрасывает ошибку любого шага, чтобы транзакция откатилась целиком', async () => {
        const { transactions, repository } = createRepository();
        transactions.executorMock.query.mockImplementation((query: { sql?: string }) => {
            if ((query.sql ?? '').includes('INSERT INTO vocal_ai_call_transcript_lines')) {
                return Promise.reject(new Error('transcript insert failed'));
            }
            return Promise.resolve({});
        });
        const call = buildCall(1, true);
        call.markDetailSynced(new Date('2026-02-01T00:00:00Z'), call.currentDetailVersion);

        await expect(repository.saveDetail(call, buildTranscript(1))).rejects.toThrow(
            'transcript insert failed',
        );
        const statements = transactions.executorMock.query.mock.calls.map(sqlOf);
        expect(statements.some((text) => text.includes('SET detail_synced_at'))).toBe(false);
    });
});
