import { createVocalAiSettings } from './infrastructure/config/vocal-ai-settings.test-support';
import { randomUUID } from 'node:crypto';
import { PinoLogger } from 'nestjs-pino';
import { Client } from 'pg';
import { createPool, type DatabasePool } from 'slonik';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate } from '../../database/postgres/migrator';
import { TransactionRunner } from '../../database/postgres/transaction-runner';
import { createCardDto } from './application/test-support/call-card-dto';
import { BackfillProjectCallsUseCase } from './application/use-cases/backfill-project-calls.use-case';
import { FetchCallDetailUseCase } from './application/use-cases/fetch-call-detail.use-case';
import { SyncProjectCallsUseCase } from './application/use-cases/sync-project-calls.use-case';
import { SyncReferenceDataUseCase } from './application/use-cases/sync-reference-data.use-case';
import { MetricGroup } from './domain/entities/reference/metric-group.entity';
import { Metric } from './domain/entities/reference/metric.entity';
import { ProjectReferenceSnapshot } from './domain/entities/reference/project-reference-snapshot';
import { ReferenceCampaign } from './domain/entities/reference/reference-campaign.entity';
import { ReferenceProject } from './domain/entities/reference/reference-project.entity';
import { ReferenceSpace } from './domain/entities/reference/reference-space.entity';
import { SummaryType } from './domain/entities/reference/summary-type.entity';
import { TagValue } from './domain/entities/reference/tag-value.entity';
import { Tag } from './domain/entities/reference/tag.entity';
import {
    type CallDetailQueueItem,
    CallDetailQueuePort,
} from './domain/ports/call-detail-queue.port';
import type {
    VocalAiCallCardDto,
    VocalAiCallDetailDto,
    VocalAiListCallsWindowKind,
    VocalAiLoginCredentials,
    VocalAiSession,
} from './domain/ports/vocal-ai-gateway.port';
import { VocalAiGatewayPort } from './domain/ports/vocal-ai-gateway.port';
import { CallId } from './domain/value-objects/call-id.value-object';
import { MetricGrade } from './domain/value-objects/metric-grade.value-object';
import { ProjectSettings } from './domain/value-objects/project-settings.value-object';
import type { SyncWindow } from './domain/value-objects/sync-window.value-object';
import { CallTranscriptRepository } from './infrastructure/persistence/slonik-call-transcript.repository';
import { CallRepository } from './infrastructure/persistence/slonik-call.repository';
import { ReferenceRepository } from './infrastructure/persistence/slonik-reference.repository';
import { SyncCursorRepository } from './infrastructure/persistence/slonik-sync-cursor.repository';

// Интеграционный тест: нужна PostgreSQL. Без PROGRAMS_ETL_TEST_ADMIN_URL тест пропускается.
const adminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;

const BACKFILL_PAGE_WINDOW_MS = 200 * 365 * 24 * 60 * 60 * 1000;
const PROJECT_ID = '9100';
const CALL_ID = 9001;
const CALL_WITH_UNKNOWN_METRIC_ID = 9002;
const CAMPAIGN_ID = 1;
const SPACE_ID = 10;
const GROUP_ID = '701';
const METRIC_ID = '801';
const UNKNOWN_METRIC_ID = '899';
const TAG_ID = '601';
const TAG_VALUE_IDS = ['611', '612'];
const SUMMARY_TYPE_ID = '501';
/** id реплик VocalAI уникальны глобально, поэтому у каждого звонка свои. */
const lineIds = (callId: number): [number, number] => [callId * 100 + 1, callId * 100 + 2];

function withDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = `/${database}`;
    return parsed.toString();
}

function projectSettings(): ProjectSettings {
    return new ProjectSettings({
        isChecklistActive: true,
        connectionId: 7,
        connectionTitle: 'Подключение',
        fieldTitles: {
            field1: null,
            field2: null,
            field3: null,
            field4: null,
            field5: null,
            field6: null,
            fieldAi: null,
        },
        minMetricScore: 0,
        maxMetricScore: 10,
        problemCall: { mode: 'percent', threshold: 50, unit: '%' },
    });
}

function referenceProject(): ReferenceProject {
    return ReferenceProject.create({
        projectId: PROJECT_ID,
        spaceId: SPACE_ID,
        title: 'Проект интеграции',
        description: null,
        totalCalls: 2,
        settings: projectSettings(),
        isActive: true,
    });
}

function referenceSnapshot(): ProjectReferenceSnapshot {
    return ProjectReferenceSnapshot.create({
        project: referenceProject(),
        metricGroups: [
            MetricGroup.create({
                groupId: GROUP_ID,
                projectId: PROJECT_ID,
                name: 'Приветствие и контакт',
                color: null,
                isActive: true,
            }),
        ],
        metrics: [
            Metric.create({
                metricId: METRIC_ID,
                projectId: PROJECT_ID,
                groupId: GROUP_ID,
                title: 'Приветствие',
                description: null,
                examples: null,
                recommendationsPrompt: null,
                exceptions: null,
                color: null,
                minScore: 0,
                maxScore: 10,
                isSumScore: false,
                isRecommendationsActive: false,
                isActive: true,
                createdAt: null,
                grades: [new MetricGrade({ value: 10, description: 'отлично' })],
            }),
        ],
        tags: [
            Tag.create({
                tagId: TAG_ID,
                projectId: PROJECT_ID,
                title: 'Тема',
                type: null,
                prompt: null,
                isActive: true,
                isVisibleToManager: false,
                createdAt: null,
                updatedAt: null,
                values: TAG_VALUE_IDS.map((tagValueId) =>
                    TagValue.create({
                        tagValueId,
                        tagId: TAG_ID,
                        value: `Значение ${tagValueId}`,
                        description: null,
                        color: null,
                        position: null,
                        isActive: true,
                    }),
                ),
            }),
        ],
        summaryTypes: [
            SummaryType.create({
                summaryTypeId: SUMMARY_TYPE_ID,
                projectId: PROJECT_ID,
                title: 'Итог звонка',
                isActive: true,
            }),
        ],
    });
}

function metricScoreDto(
    metricId: string,
    citations: number[],
): VocalAiCallCardDto['metricScores'][number] {
    return {
        metricId,
        metricGroupId: metricId === METRIC_ID ? GROUP_ID : null,
        metricTitle: null,
        scoreValue: 8,
        maxScore: 10,
        isSumScore: false,
        reason: null,
        recommendations: null,
        isException: false,
        citations,
        editedBy: null,
        editedAt: null,
    };
}

function cardFixture(callId: number, metricId: string): VocalAiCallCardDto {
    return createCardDto(callId, PROJECT_ID, {
        spaceId: SPACE_ID,
        metricScores: [metricScoreDto(metricId, lineIds(callId))],
        // Два значения одного тега в одном звонке.
        tags: TAG_VALUE_IDS.map((tagValueId) => ({
            tagId: TAG_ID,
            tagValueId,
            tagTitle: null,
            tagValueText: null,
        })),
        summaries: [
            {
                summaryTypeId: SUMMARY_TYPE_ID,
                summaryTitle: null,
                summaryText: 'Звонок прошёл хорошо',
            },
        ],
    });
}

function detailFixture(callId: number, metricId: string): VocalAiCallDetailDto {
    return {
        ...cardFixture(callId, metricId),
        groupScores: [{ groupId: GROUP_ID, groupTitle: null, scoreSum: 8, scoreSumMax: 10 }],
        transcriptLines: [
            {
                lineId: lineIds(callId)[0],
                lineIndex: 0,
                speakerName: 'Иванов',
                speakerRole: 'manager',
                startTimeSeconds: 0,
                endTimeSeconds: 3,
                text: 'Добрый день!',
            },
            {
                lineId: lineIds(callId)[1],
                lineIndex: 1,
                speakerName: 'Клиент',
                speakerRole: 'client',
                startTimeSeconds: 3,
                endTimeSeconds: 6,
                text: 'Здравствуйте',
            },
        ],
    };
}

/** Test double: синтетические данные VocalAI, без HTTP. */
class FakeVocalAiGateway extends VocalAiGatewayPort {
    readonly detailRequests: number[] = [];

    login(_credentials: VocalAiLoginCredentials): Promise<VocalAiSession> {
        throw new Error('login must not be called in this scenario');
    }

    refreshToken(_session: VocalAiSession): Promise<VocalAiSession> {
        throw new Error('refreshToken must not be called in this scenario');
    }

    listCampaigns(): Promise<ReferenceCampaign[]> {
        return Promise.resolve([
            ReferenceCampaign.create({ campaignId: CAMPAIGN_ID, title: 'Кампания' }),
        ]);
    }

    listSpaces(_campaignId: number): Promise<ReferenceSpace[]> {
        return Promise.resolve([
            ReferenceSpace.create({
                spaceId: SPACE_ID,
                campaignId: CAMPAIGN_ID,
                title: 'Пространство',
                description: null,
                createdAt: null,
                isActive: true,
            }),
        ]);
    }

    listProjects(_spaceId: number): Promise<ReferenceProject[]> {
        return Promise.resolve([referenceProject()]);
    }

    getProjectReference(_projectId: string): Promise<ProjectReferenceSnapshot> {
        return Promise.resolve(referenceSnapshot());
    }

    listCalls(
        _projectId: string,
        _window: SyncWindow,
        _windowKind: VocalAiListCallsWindowKind,
    ): Promise<VocalAiCallCardDto[]> {
        return Promise.resolve([
            cardFixture(CALL_ID, METRIC_ID),
            cardFixture(CALL_WITH_UNKNOWN_METRIC_ID, UNKNOWN_METRIC_ID),
        ]);
    }

    getCallDetail(callId: CallId, _projectId: string): Promise<VocalAiCallDetailDto> {
        this.detailRequests.push(callId.value);
        const metricId = callId.value === CALL_ID ? METRIC_ID : UNKNOWN_METRIC_ID;
        return Promise.resolve(detailFixture(callId.value, metricId));
    }
}

class RecordingDetailQueue extends CallDetailQueuePort {
    readonly items: CallDetailQueueItem[] = [];

    enqueue(items: readonly CallDetailQueueItem[]): Promise<void> {
        this.items.push(...items);
        return Promise.resolve();
    }
}

describe.skipIf(adminUrl === undefined)('vocal-ai module integration', () => {
    const dbName = `vocal_ai_integration_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    let client: Client;
    let pool: DatabasePool;
    let transactions: TransactionRunner;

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
    }, 60_000);

    afterAll(async () => {
        await pool.end();
        await client.end();
        const admin = new Client({ connectionString: adminUrl });
        await admin.connect();
        await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
        await admin.end();
    });

    it('syncs reference data, backfills the list, fetches details and serves names and transcript from the database', async () => {
        const logger = new PinoLogger({ pinoHttp: { level: 'silent' } });
        const callRepository = new CallRepository(transactions, logger);
        const transcriptRepository = new CallTranscriptRepository(transactions);
        const cursorRepository = new SyncCursorRepository(transactions);
        const referenceRepository = new ReferenceRepository(transactions);
        const gateway = new FakeVocalAiGateway();
        const queue = new RecordingDetailQueue();

        const syncReferenceData = new SyncReferenceDataUseCase(
            gateway,
            referenceRepository,
            logger,
        );
        const backfill = new BackfillProjectCallsUseCase(
            gateway,
            callRepository,
            cursorRepository,
            queue,
            BACKFILL_PAGE_WINDOW_MS,
            new Date(0),
            logger,
        );
        const syncProjectCalls = new SyncProjectCallsUseCase(
            gateway,
            callRepository,
            cursorRepository,
            backfill,
            referenceRepository,
            syncReferenceData,
            queue,
            createVocalAiSettings(),
            logger,
        );
        const fetchCallDetail = new FetchCallDetailUseCase(gateway, callRepository, logger);

        // 1. Первая синхронизация: справочники, затем backfill списка и постановка детализации.
        expect(await referenceRepository.isProjectReferenceSynced(PROJECT_ID)).toBe(false);
        const result = await syncProjectCalls.execute(PROJECT_ID, new Date());
        expect(result.syncedCallsCount).toBe(2);
        expect(await referenceRepository.isProjectReferenceSynced(PROJECT_ID)).toBe(true);
        expect(queue.items.map((item) => item.callId).sort()).toEqual([
            CALL_ID,
            CALL_WITH_UNKNOWN_METRIC_ID,
        ]);

        // До детализации транскрипция недоступна, баллы групп не записаны.
        expect(await transcriptRepository.findByCallId(new CallId(CALL_ID))).toBeNull();
        const groupScoresBefore = await client.query(
            'SELECT 1 FROM vocal_ai_call_group_scores WHERE call_id = $1',
            [CALL_ID],
        );
        expect(groupScoresBefore.rowCount).toBe(0);

        // 2. Обработка поставленных job.
        for (const item of queue.items) {
            await fetchCallDetail.execute(new CallId(item.callId), item.projectId);
        }
        expect(gateway.detailRequests.sort()).toEqual([CALL_ID, CALL_WITH_UNKNOWN_METRIC_ID]);
        const groupScores = await client.query(
            'SELECT group_id FROM vocal_ai_call_group_scores WHERE call_id = $1',
            [CALL_ID],
        );
        expect(groupScores.rowCount).toBe(1);

        // 3. Агентские чтения: названия из справочников и реплики.
        const call = (
            await callRepository.findByFilter({ callId: new CallId(CALL_ID), limit: 1 })
        )[0];
        const names = await callRepository.findReferenceNames(new CallId(CALL_ID));
        expect(call.metricScores.map((s) => names.metricTitles.get(s.metricId))).toEqual([
            'Приветствие',
        ]);
        expect(call.groupScores.map((s) => names.groupNames.get(s.groupId))).toEqual([
            'Приветствие и контакт',
        ]);
        expect(call.summaries.map((s) => names.summaryTitles.get(s.summaryTypeId))).toEqual([
            'Итог звонка',
        ]);
        expect(call.tags.map((t) => names.tagTitles.get(t.tagId))).toEqual(['Тема', 'Тема']);
        expect(call.tags.map((t) => names.tagValues.get(t.tagValueId)?.value).sort()).toEqual([
            'Значение 611',
            'Значение 612',
        ]);

        const transcript = await transcriptRepository.findByCallId(new CallId(CALL_ID));
        expect(transcript?.lines.map((line) => line.text)).toEqual([
            'Добрый день!',
            'Здравствуйте',
        ]);

        // 4. Звонок с метрикой вне справочника сохранён, запись справочника создана.
        const unknownMetric = await client.query(
            'SELECT metric_id FROM vocal_ai_metrics WHERE metric_id = $1',
            [UNKNOWN_METRIC_ID],
        );
        expect(unknownMetric.rowCount).toBe(1);
        const unknownScores = await client.query(
            'SELECT 1 FROM vocal_ai_call_metric_scores WHERE call_id = $1 AND metric_id = $2',
            [CALL_WITH_UNKNOWN_METRIC_ID, UNKNOWN_METRIC_ID],
        );
        expect(unknownScores.rowCount).toBe(1);

        // 5. Два значения одного тега сохранены.
        const tagRows = await client.query(
            'SELECT tag_value_id FROM vocal_ai_call_tags WHERE call_id = $1',
            [CALL_ID],
        );
        expect(tagRows.rowCount).toBe(2);
    });
});
