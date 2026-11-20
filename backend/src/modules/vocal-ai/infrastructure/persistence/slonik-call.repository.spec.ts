import { randomUUID } from 'node:crypto';
import { PinoLogger } from 'nestjs-pino';
import { Client } from 'pg';
import { createPool, type DatabasePool } from 'slonik';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../../../../database/postgres/migrator';
import { TransactionRunner } from '../../../../database/postgres/transaction-runner';
import {
    Call,
    type CallReferenceHints,
    EMPTY_CALL_REFERENCE_HINTS,
} from '../../domain/entities/call.entity';
import { CallGroupScore } from '../../domain/entities/call-group-score.entity';
import { CallMetricScore } from '../../domain/entities/call-metric-score.entity';
import { CallSummary } from '../../domain/entities/call-summary.entity';
import { CallTag } from '../../domain/entities/call-tag.entity';
import { CallTranscript } from '../../domain/entities/call-transcript.entity';
import { CallTranscriptLine } from '../../domain/entities/call-transcript-line.entity';
import { CallCustomFields } from '../../domain/value-objects/call-custom-fields.value-object';
import { CallDetailVersion } from '../../domain/value-objects/call-detail-version.value-object';
import { CallFileInfo } from '../../domain/value-objects/call-file-info.value-object';
import { CallId } from '../../domain/value-objects/call-id.value-object';
import { CallSpeechStats } from '../../domain/value-objects/call-speech-stats.value-object';
import { CallRepository } from './slonik-call.repository';

// Интеграционный тест: нужна PostgreSQL. Без PROGRAMS_ETL_TEST_ADMIN_URL тест пропускается.
const adminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;

function withDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = `/${database}`;
    return parsed.toString();
}

interface BuildCallOptions {
    callId: number;
    projectId?: string;
    manager?: string | null;
    callCreatedAt?: Date | null;
    scoredAt?: Date | null;
    rescoredAt?: Date | null;
    isTranscription?: boolean;
    totalScore?: number | null;
    maxScore?: number | null;
    metricScores?: CallMetricScore[];
    groupScores?: CallGroupScore[];
    tags?: CallTag[];
    summaries?: CallSummary[];
    referenceHints?: CallReferenceHints;
}

function buildCall(options: BuildCallOptions): Call {
    const call = Call.create({
        callId: new CallId(options.callId),
        projectId: options.projectId ?? 'project-1',
        manager: options.manager ?? 'Иванов',
        managerExternalId: 'ivanov@example.com',
        client: 'Клиент',
        callType: 'incoming',
        connectionTitle: 'Телефония',
        spaceId: 5,
        callCreatedAt: options.callCreatedAt ?? new Date('2026-01-10T10:00:00Z'),
        callCompletedAt: new Date('2026-01-10T10:05:00Z'),
        scoredAt: options.scoredAt ?? null,
        rescoredAt: options.rescoredAt ?? null,
        durationSeconds: 300,
        mark: 'A1B2C3D4-0000-4000-8000-000000000001',
        totalScore: options.totalScore ?? null,
        maxScore: options.maxScore ?? null,
        file: new CallFileInfo({
            fileId: 77,
            name: 'call.mp3',
            extension: 'mp3',
            sizeKb: 120.5,
            durationSeconds: 300,
            isDeleted: false,
        }),
        speech: new CallSpeechStats({
            managerSpeed: 1.61,
            managerPart: 54.54,
            clientSpeed: 1.2,
            clientPart: 45.46,
        }),
        emotions: { manager: 'calm' },
        isTranscription: options.isTranscription ?? false,
        isScored: true,
        transcriptionFailedAttempts: 0,
        customFields: new CallCustomFields({ field1: 'f1', callMetadata: { source: 'crm' } }),
        referenceHints: options.referenceHints,
    });
    call.replaceChildren(
        options.metricScores ?? [],
        options.groupScores ?? [],
        options.tags ?? [],
        options.summaries ?? [],
    );
    return call;
}

function metricScore(
    callId: number,
    metricId: string,
    scoreValue = 5,
    maxScore = 10,
    groupId: string | null = null,
): CallMetricScore {
    return new CallMetricScore({
        callId,
        metricId,
        metricGroupId: groupId,
        scoreValue,
        maxScore,
        isSumScore: false,
        reason: null,
        recommendations: null,
        isException: false,
        citations: [],
        editedBy: null,
        editedAt: null,
    });
}

function groupScore(
    callId: number,
    groupId: string,
    scoreSum = 4,
    scoreSumMax = 8,
): CallGroupScore {
    return new CallGroupScore({ callId, groupId, scoreSum, scoreSumMax });
}

function tag(callId: number, tagId: string, tagValueId: string): CallTag {
    return new CallTag({ callId, tagId, tagValueId });
}

function summary(callId: number, summaryTypeId = '900'): CallSummary {
    return new CallSummary({ callId, summaryTypeId, summaryText: `text-${summaryTypeId}` });
}

function transcriptOf(callId: number, lineIds: number[]): CallTranscript {
    return CallTranscript.create({
        callId: new CallId(callId),
        lines: lineIds.map(
            (lineId, lineIndex) =>
                new CallTranscriptLine({
                    callId,
                    lineId,
                    lineIndex,
                    speakerName: 'Иван',
                    speakerRole: 'manager',
                    startTimeSeconds: lineIndex,
                    endTimeSeconds: lineIndex + 1,
                    text: `Строка ${String(lineId)}`,
                }),
        ),
    });
}

describe.skipIf(adminUrl === undefined)('CallRepository', () => {
    const dbName = `call_repo_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    let client: Client;
    let pool: DatabasePool;
    let transactions: TransactionRunner;
    let repository: CallRepository;

    beforeAll(async () => {
        const admin = new Client({ connectionString: adminUrl });
        await admin.connect();
        await admin.query(`CREATE DATABASE ${dbName}`);
        await admin.end();
        const dbUrl = withDatabase(adminUrl ?? '', dbName);
        await migrate(dbUrl);
        client = new Client({ connectionString: dbUrl });
        await client.connect();
        pool = await createPool(dbUrl);
        transactions = new TransactionRunner(
            pool,
            new PinoLogger({ pinoHttp: { level: 'silent' } }),
        );
        repository = new CallRepository(
            transactions,
            new PinoLogger({ pinoHttp: { level: 'silent' } }),
        );
    }, 60_000);

    afterAll(async () => {
        await pool.end();
        await client.end();
        const admin = new Client({ connectionString: adminUrl });
        await admin.connect();
        await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
        await admin.end();
    });

    beforeEach(async () => {
        await client.query('DELETE FROM vocal_ai_calls');
        await client.query('DELETE FROM vocal_ai_metrics');
        await client.query('DELETE FROM vocal_ai_metric_groups');
        await client.query('DELETE FROM vocal_ai_tag_values');
        await client.query('DELETE FROM vocal_ai_tags');
        await client.query('DELETE FROM vocal_ai_summary_types');
        await client.query('DELETE FROM vocal_ai_projects');
    });

    async function count(table: string, where = 'TRUE'): Promise<number> {
        const result = await client.query(`SELECT count(*)::int AS n FROM ${table} WHERE ${where}`);
        return (result.rows[0] as { n: number }).n;
    }

    async function titleOf(table: string, column: string, where: string): Promise<string> {
        const result = await client.query(`SELECT ${column} AS t FROM ${table} WHERE ${where}`);
        return (result.rows[0] as { t: string }).t;
    }

    describe('saveFromList', () => {
        it('reports no failed callIds when every call persists', async () => {
            expect(await repository.saveFromList([buildCall({ callId: 1 })])).toEqual([]);
        });

        it('saves the full card', async () => {
            await repository.saveFromList([buildCall({ callId: 1 })]);

            const [found] = await repository.findByFilter({});
            expect(found.managerExternalId).toBe('ivanov@example.com');
            expect(found.connectionTitle).toBe('Телефония');
            expect(found.spaceId).toBe(5);
            expect(found.mark).toBe('A1B2C3D4-0000-4000-8000-000000000001');
            expect(found.file.fileId).toBe(77);
            expect(found.file.name).toBe('call.mp3');
            expect(found.speech.managerPart).toBeCloseTo(54.54, 5);
            expect(found.speech.managerSpeed).toBeCloseTo(1.61, 5);
            expect(found.emotions).toEqual({ manager: 'calm' });
            expect(found.isScored).toBe(true);
            expect(found.customFields.field1).toBe('f1');
            expect(found.customFields.callMetadata).toEqual({ source: 'crm' });
            expect(found.detailSyncedAt).toBeNull();
        });

        it('creates reference entries from the call data without overwriting existing ones', async () => {
            await client.query(
                `INSERT INTO vocal_ai_projects (project_id, title) VALUES ('project-1', 'Проект')`,
            );
            await client.query(
                `INSERT INTO vocal_ai_metrics (metric_id, project_id, title) VALUES (7, 'project-1', 'Приветствие')`,
            );

            await repository.saveFromList([
                buildCall({
                    callId: 1,
                    metricScores: [metricScore(1, '7', 5, 10, '3'), metricScore(1, '8')],
                    tags: [tag(1, '50', '51')],
                    summaries: [summary(1, '900')],
                }),
            ]);

            const projectTitle = await client.query(
                `SELECT title FROM vocal_ai_projects WHERE project_id = 'project-1'`,
            );
            expect(projectTitle.rows).toEqual([{ title: 'Проект' }]);
            const metricTitle = await client.query(
                `SELECT title FROM vocal_ai_metrics WHERE metric_id = 7`,
            );
            expect(metricTitle.rows).toEqual([{ title: 'Приветствие' }]);
            expect(await count('vocal_ai_metrics')).toBe(2);
            expect(await count('vocal_ai_metric_groups', 'group_id = 3')).toBe(1);
            expect(await count('vocal_ai_tags', 'tag_id = 50')).toBe(1);
            expect(await count('vocal_ai_tag_values', 'tag_value_id = 51 AND tag_id = 50')).toBe(1);
            expect(await count('vocal_ai_summary_types', 'summary_type_id = 900')).toBe(1);
        });

        it('names new reference entries from the call and upgrades only id placeholders', async () => {
            await client.query(
                `INSERT INTO vocal_ai_projects (project_id, title) VALUES ('project-1', 'Проект')`,
            );
            await client.query(
                `INSERT INTO vocal_ai_metrics (metric_id, project_id, title) VALUES (7, 'project-1', 'Из справочника')`,
            );
            // Список звонков не содержит названия группы: запись справочника получает id.
            await repository.saveFromList([
                buildCall({ callId: 3, metricScores: [metricScore(3, '8', 5, 10, '3')] }),
            ]);
            expect(await titleOf('vocal_ai_metric_groups', 'name', 'group_id = 3')).toBe('3');

            const detailed = buildCall({
                callId: 3,
                metricScores: [metricScore(3, '7', 5, 10, '3'), metricScore(3, '8', 5, 10, '3')],
                groupScores: [groupScore(3, '3')],
                summaries: [summary(3, '1544')],
                referenceHints: {
                    ...EMPTY_CALL_REFERENCE_HINTS,
                    metricTitles: new Map([
                        ['7', 'Из звонка'],
                        ['8', 'Закрытие сделки'],
                    ]),
                    groupNames: new Map([['3', 'Основные критерии']]),
                    summaryTitles: new Map([['1544', 'Саммари звонка']]),
                },
            });
            await repository.saveDetail(detailed, transcriptOf(3, []));

            expect(await titleOf('vocal_ai_metric_groups', 'name', 'group_id = 3')).toBe(
                'Основные критерии',
            );
            expect(await titleOf('vocal_ai_metrics', 'title', 'metric_id = 8')).toBe(
                'Закрытие сделки',
            );
            expect(await titleOf('vocal_ai_metrics', 'title', 'metric_id = 7')).toBe(
                'Из справочника',
            );
            expect(await titleOf('vocal_ai_summary_types', 'title', 'summary_type_id = 1544')).toBe(
                'Саммари звонка',
            );
        });

        it('saveDetail creates the project of a call that was never saved from the list', async () => {
            await repository.saveDetail(
                buildCall({
                    callId: 4,
                    projectId: 'project-9',
                    metricScores: [metricScore(4, '8', 5, 10, '3')],
                    groupScores: [groupScore(4, '3')],
                }),
                transcriptOf(4, []),
            );

            expect(await count('vocal_ai_projects', "project_id = 'project-9'")).toBe(1);
            expect(await count('vocal_ai_call_group_scores', 'call_id = 4')).toBe(1);
        });

        it('fully replaces children of an existing call on re-save with a different set', async () => {
            await repository.saveFromList([
                buildCall({
                    callId: 2,
                    metricScores: [metricScore(2, '1'), metricScore(2, '2')],
                    tags: [tag(2, '50', '51')],
                }),
            ]);

            await repository.saveFromList([
                buildCall({ callId: 2, manager: 'Петров', metricScores: [metricScore(2, '3')] }),
            ]);

            const [found] = await repository.findByFilter({});
            expect(found.manager).toBe('Петров');
            expect(found.metricScores.map((s) => s.metricId)).toEqual(['3']);
            expect(found.tags).toEqual([]);
        });

        it('keeps the transcript, group scores and detail_synced_at of an already detailed call', async () => {
            const detailed = buildCall({
                callId: 3,
                scoredAt: new Date('2026-01-11T00:00:00Z'),
                metricScores: [metricScore(3, '1', 5, 10, '3')],
                groupScores: [groupScore(3, '3')],
            });
            detailed.markDetailSynced(
                new Date('2026-01-12T00:00:00Z'),
                detailed.currentDetailVersion,
            );
            await repository.saveDetail(detailed, transcriptOf(3, [101, 102]));

            await repository.saveFromList([
                buildCall({
                    callId: 3,
                    manager: 'Обновлён',
                    scoredAt: new Date('2026-01-11T00:00:00Z'),
                    metricScores: [metricScore(3, '1', 6, 10, '3')],
                }),
            ]);

            expect(await count('vocal_ai_call_transcript_lines', 'call_id = 3')).toBe(2);
            expect(await count('vocal_ai_call_group_scores', 'call_id = 3')).toBe(1);
            const [found] = await repository.findByFilter({ callId: new CallId(3) });
            expect(found.manager).toBe('Обновлён');
            expect(found.detailSyncedAt).not.toBeNull();
        });

        it('does not touch calls not included in the current save', async () => {
            await repository.saveFromList([
                buildCall({ callId: 3 }),
                buildCall({ callId: 4, manager: 'Сидоров' }),
            ]);

            await repository.saveFromList([buildCall({ callId: 3, manager: 'Обновлён' })]);

            const calls = await repository.findByFilter({});
            const byId = new Map(calls.map((c) => [c.callId.value, c]));
            expect(byId.get(3)?.manager).toBe('Обновлён');
            expect(byId.get(4)?.manager).toBe('Сидоров');
        });

        it('does nothing for an empty list', async () => {
            await expect(repository.saveFromList([])).resolves.toEqual([]);
        });
    });

    describe('saveDetail', () => {
        it('saves group scores, transcript lines with line_id and detail_synced_at/detail_version', async () => {
            const call = buildCall({
                callId: 5,
                scoredAt: new Date('2026-01-11T00:00:00Z'),
                isTranscription: true,
                metricScores: [metricScore(5, '1', 5, 10, '3')],
                groupScores: [groupScore(5, '3')],
            });
            call.markDetailSynced(new Date('2026-01-12T00:00:00Z'), call.currentDetailVersion);

            await repository.saveDetail(call, transcriptOf(5, [201, 202]));

            const lines = await client.query(
                'SELECT line_id::int AS line_id FROM vocal_ai_call_transcript_lines WHERE call_id = 5 ORDER BY line_index',
            );
            expect(lines.rows).toEqual([{ line_id: 201 }, { line_id: 202 }]);
            const [found] = await repository.findByFilter({ callId: new CallId(5) });
            expect(found.groupScores.map((g) => [g.groupId, g.scoreSum, g.scoreSumMax])).toEqual([
                ['3', 4, 8],
            ]);
            expect(found.detailSyncedAt?.toISOString()).toBe('2026-01-12T00:00:00.000Z');
            expect(found.detailVersion?.equals(call.currentDetailVersion)).toBe(true);
        });

        it('replaces group scores and transcript lines on repeated save', async () => {
            const first = buildCall({
                callId: 6,
                groupScores: [groupScore(6, '3'), groupScore(6, '4')],
            });
            await repository.saveDetail(first, transcriptOf(6, [301, 302]));

            const second = buildCall({ callId: 6, groupScores: [groupScore(6, '4', 1, 2)] });
            await repository.saveDetail(second, transcriptOf(6, [303]));

            expect(await count('vocal_ai_call_group_scores', 'call_id = 6')).toBe(1);
            const lines = await client.query(
                'SELECT line_id::int AS line_id FROM vocal_ai_call_transcript_lines WHERE call_id = 6',
            );
            expect(lines.rows).toEqual([{ line_id: 303 }]);
        });

        it('leaves the call untouched when a step fails (duplicate line_id of another call)', async () => {
            const original = buildCall({ callId: 7, manager: 'Исходный' });
            await repository.saveDetail(original, transcriptOf(7, [401]));
            await repository.saveFromList([buildCall({ callId: 8 })]);

            const clash = buildCall({
                callId: 8,
                manager: 'Новый',
                groupScores: [groupScore(8, '3')],
            });
            await expect(repository.saveDetail(clash, transcriptOf(8, [401]))).rejects.toThrow();

            const [found] = await repository.findByFilter({ callId: new CallId(8) });
            expect(found.manager).toBe('Иванов');
            expect(found.groupScores).toEqual([]);
            expect(found.detailSyncedAt).toBeNull();
        });
    });

    describe('findDetailVersions / findPendingDetail / markDetailSynced', () => {
        it('returns the stored version, null without detail, and omits unknown calls', async () => {
            const detailed = buildCall({
                callId: 10,
                scoredAt: new Date('2026-01-11T00:00:00Z'),
                rescoredAt: new Date('2026-01-12T00:00:00Z'),
            });
            detailed.markDetailSynced(
                new Date('2026-01-13T00:00:00Z'),
                detailed.currentDetailVersion,
            );
            await repository.saveDetail(detailed, transcriptOf(10, []));
            await repository.saveFromList([buildCall({ callId: 11 })]);

            const versions = await repository.findDetailVersions([10, 11, 999]);

            expect(versions.get(10)?.equals(detailed.currentDetailVersion)).toBe(true);
            expect(versions.get(11)).toBeNull();
            expect(versions.has(999)).toBe(false);
        });

        it('returns an empty map for no ids', async () => {
            expect((await repository.findDetailVersions([])).size).toBe(0);
        });

        it('findPendingDetail returns calls without detail or with a stale version, up to limit', async () => {
            const synced = buildCall({ callId: 20, scoredAt: new Date('2026-01-11T00:00:00Z') });
            synced.markDetailSynced(new Date('2026-01-13T00:00:00Z'), synced.currentDetailVersion);
            await repository.saveDetail(synced, transcriptOf(20, []));

            const stale = buildCall({ callId: 21, scoredAt: new Date('2026-01-11T00:00:00Z') });
            stale.markDetailSynced(new Date('2026-01-13T00:00:00Z'), stale.currentDetailVersion);
            await repository.saveDetail(stale, transcriptOf(21, []));
            await repository.saveFromList([
                buildCall({
                    callId: 21,
                    scoredAt: new Date('2026-01-11T00:00:00Z'),
                    rescoredAt: new Date('2026-01-14T00:00:00Z'),
                }),
                buildCall({ callId: 22 }),
                buildCall({ callId: 23, projectId: 'project-2' }),
            ]);

            const pending = await repository.findPendingDetail('project-1', 10);

            expect(pending.map((item) => item.callId)).toEqual([21, 22]);
            expect(pending[0]?.version.rescoredAt?.toISOString()).toBe('2026-01-14T00:00:00.000Z');
            expect(await repository.findPendingDetail('project-1', 1)).toHaveLength(1);
        });

        it('markDetailSynced removes the call from pending (404 detail)', async () => {
            await repository.saveFromList([buildCall({ callId: 30 })]);
            const version = new CallDetailVersion({
                scoredAt: null,
                rescoredAt: null,
                isTranscription: false,
            });

            await repository.markDetailSynced(
                new CallId(30),
                new Date('2026-01-15T00:00:00Z'),
                version,
            );

            expect(await repository.findPendingDetail('project-1', 10)).toEqual([]);
            const [found] = await repository.findByFilter({ callId: new CallId(30) });
            expect(found.detailSyncedAt?.toISOString()).toBe('2026-01-15T00:00:00.000Z');
        });
    });

    describe('findByFilter', () => {
        beforeEach(async () => {
            await repository.saveFromList([
                buildCall({
                    callId: 10,
                    projectId: 'project-a',
                    manager: 'Иванов',
                    callCreatedAt: new Date('2026-01-01T00:00:00Z'),
                    totalScore: 9,
                    maxScore: 10,
                    tags: [tag(10, '50', '51')],
                    metricScores: [metricScore(10, '1')],
                }),
                buildCall({
                    callId: 11,
                    projectId: 'project-a',
                    manager: 'Петров',
                    callCreatedAt: new Date('2026-02-01T00:00:00Z'),
                    totalScore: 3,
                    maxScore: 10,
                    tags: [tag(11, '60', '61')],
                    metricScores: [metricScore(11, '2')],
                }),
                buildCall({
                    callId: 12,
                    projectId: 'project-b',
                    manager: 'Иванов',
                    callCreatedAt: new Date('2026-01-15T00:00:00Z'),
                    totalScore: 5,
                    maxScore: 10,
                }),
            ]);
        });

        it('filters by projectId', async () => {
            const calls = await repository.findByFilter({ projectId: 'project-a' });
            expect(calls.map((c) => c.callId.value).sort()).toEqual([10, 11]);
        });

        it('filters by manager', async () => {
            const calls = await repository.findByFilter({ manager: 'Иванов' });
            expect(calls.map((c) => c.callId.value).sort()).toEqual([10, 12]);
        });

        it('filters by call date range', async () => {
            const calls = await repository.findByFilter({
                callDateFrom: new Date('2026-01-10T00:00:00Z'),
                callDateTo: new Date('2026-01-31T23:59:59Z'),
            });
            expect(calls.map((c) => c.callId.value)).toEqual([12]);
        });

        it('filters by totalScore range', async () => {
            const calls = await repository.findByFilter({ totalScoreMin: 4, totalScoreMax: 9 });
            expect(calls.map((c) => c.callId.value).sort()).toEqual([10, 12]);
        });

        it('filters by tagId through the tag values', async () => {
            const calls = await repository.findByFilter({ tagId: '60' });
            expect(calls.map((c) => c.callId.value)).toEqual([11]);
            expect(calls[0]?.tags.map((t) => [t.tagId, t.tagValueId])).toEqual([['60', '61']]);
        });

        it('matches nothing for a non-numeric tagId or metricId', async () => {
            expect(await repository.findByFilter({ tagId: 'quality' })).toEqual([]);
            expect(await repository.findByFilter({ metricId: 'greeting' })).toEqual([]);
        });

        it('filters by metricId', async () => {
            const calls = await repository.findByFilter({ metricId: '1' });
            expect(calls.map((c) => c.callId.value)).toEqual([10]);
        });

        it('combines filters with AND', async () => {
            const calls = await repository.findByFilter({
                projectId: 'project-a',
                manager: 'Петров',
            });
            expect(calls.map((c) => c.callId.value)).toEqual([11]);
        });

        it('returns an empty list when nothing matches', async () => {
            const calls = await repository.findByFilter({ projectId: 'unknown-project' });
            expect(calls).toEqual([]);
        });

        it('caps the result size by the given limit', async () => {
            const calls = await repository.findByFilter({ projectId: 'project-a', limit: 1 });
            expect(calls).toHaveLength(1);
        });

        it('caps the result size at the hard maximum regardless of a larger requested limit', async () => {
            const calls = await repository.findByFilter({ limit: 100_000 });
            expect(calls.length).toBeLessThanOrEqual(500);
        });

        it('skips the first results by the given offset, keeping the same order', async () => {
            const firstPage = await repository.findByFilter({ projectId: 'project-a', limit: 1 });
            const secondPage = await repository.findByFilter({
                projectId: 'project-a',
                limit: 1,
                offset: 1,
            });
            expect(firstPage.map((c) => c.callId.value)).not.toEqual(
                secondPage.map((c) => c.callId.value),
            );
            expect(secondPage).toHaveLength(1);
        });
    });

    describe('findReferenceNames', () => {
        it('returns names of metrics, groups, tags, tag values and summary types from the reference', async () => {
            await client.query(
                `INSERT INTO vocal_ai_projects (project_id, title) VALUES ('project-1', 'П')`,
            );
            await client.query(
                `INSERT INTO vocal_ai_metric_groups (group_id, project_id, name) VALUES (3, 'project-1', 'Этапы')`,
            );
            await client.query(
                `INSERT INTO vocal_ai_metrics (metric_id, project_id, group_id, title) VALUES (1, 'project-1', 3, 'Приветствие')`,
            );
            await client.query(
                `INSERT INTO vocal_ai_tags (tag_id, project_id, title) VALUES (50, 'project-1', 'Исход')`,
            );
            await client.query(
                `INSERT INTO vocal_ai_tag_values (tag_value_id, tag_id, value, description) VALUES (51, 50, 'Продажа', 'Сделка')`,
            );
            await client.query(
                `INSERT INTO vocal_ai_summary_types (summary_type_id, title) VALUES (900, 'Итог')`,
            );
            const call = buildCall({
                callId: 40,
                metricScores: [metricScore(40, '1', 5, 10, '3')],
                groupScores: [groupScore(40, '3')],
                tags: [tag(40, '50', '51')],
                summaries: [summary(40, '900')],
            });
            await repository.saveDetail(call, transcriptOf(40, []));

            const names = await repository.findReferenceNames(new CallId(40));

            expect(names.metricTitles.get('1')).toBe('Приветствие');
            expect(names.groupNames.get('3')).toBe('Этапы');
            expect(names.tagTitles.get('50')).toBe('Исход');
            expect(names.tagValues.get('51')).toEqual({ value: 'Продажа', description: 'Сделка' });
            expect(names.summaryTitles.get('900')).toBe('Итог');
        });
    });

    describe('countByFilter', () => {
        beforeEach(async () => {
            await repository.saveFromList([
                buildCall({ callId: 15, projectId: 'project-a' }),
                buildCall({ callId: 16, projectId: 'project-a' }),
                buildCall({ callId: 17, projectId: 'project-b' }),
            ]);
        });

        it('counts all matching calls regardless of limit/offset', async () => {
            const count = await repository.countByFilter({ projectId: 'project-a' });
            expect(count).toBe(2);
        });

        it('returns zero when nothing matches', async () => {
            const count = await repository.countByFilter({ projectId: 'unknown-project' });
            expect(count).toBe(0);
        });
    });

    describe('aggregateStats', () => {
        beforeEach(async () => {
            await repository.saveFromList([
                buildCall({ callId: 20, projectId: 'project-a', totalScore: 9, maxScore: 10 }),
                buildCall({ callId: 21, projectId: 'project-a', totalScore: 2, maxScore: 10 }),
                buildCall({ callId: 22, projectId: 'project-b', totalScore: 8, maxScore: 10 }),
            ]);
        });

        it('counts calls and averages totalScore for the given filter', async () => {
            const stats = await repository.aggregateStats({ projectId: 'project-a' });
            expect(stats.callCount).toBe(2);
            expect(stats.averageScore).toBeCloseTo(5.5, 5);
        });

        it('computes the share of problematic calls (totalScore below half of maxScore)', async () => {
            const stats = await repository.aggregateStats({ projectId: 'project-a' });
            expect(stats.problematicShare).toBeCloseTo(0.5, 5);
        });

        it('returns zero count, null average and zero share when nothing matches', async () => {
            const stats = await repository.aggregateStats({ projectId: 'unknown-project' });
            expect(stats).toEqual({ callCount: 0, averageScore: null, problematicShare: 0 });
        });
    });
});
