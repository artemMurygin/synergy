import { MetricGroup } from '../../domain/entities/reference/metric-group.entity';
import { Metric } from '../../domain/entities/reference/metric.entity';
import { ReferenceCampaign } from '../../domain/entities/reference/reference-campaign.entity';
import { ReferenceProject } from '../../domain/entities/reference/reference-project.entity';
import { ReferenceSpace } from '../../domain/entities/reference/reference-space.entity';
import { TagValue } from '../../domain/entities/reference/tag-value.entity';
import { Tag } from '../../domain/entities/reference/tag.entity';
import type {
    VocalAiCallCardDto,
    VocalAiCallDetailDto,
    VocalAiCallGroupScoreDto,
    VocalAiCallMetricScoreDto,
    VocalAiCallSummaryItemDto,
    VocalAiCallTagDto,
    VocalAiTranscriptLineDto,
} from '../../domain/ports/vocal-ai-gateway.port';
import { CallSpeechStats } from '../../domain/value-objects/call-speech-stats.value-object';
import { CallId } from '../../domain/value-objects/call-id.value-object';
import { MetricGrade } from '../../domain/value-objects/metric-grade.value-object';
import { ProjectSettings } from '../../domain/value-objects/project-settings.value-object';
import type {
    CallCard,
    CallDetailResponse,
    CampaignResponse,
    ChecklistSettings,
    MetricGroupResponse,
    MetricResponse,
    ProjectInfo,
    ProjectListItem,
    SpaceResponse,
    TagResponse,
} from './vocal-ai-response.schemas';

const DEFAULT_MIN_METRIC_SCORE = 0;
const DEFAULT_MAX_METRIC_SCORE = 10;
const DEFAULT_PROBLEM_CALL_MODE = 'none';
const DEFAULT_PROBLEM_CALL_UNIT = 'percent';

function toDate(value: string | null | undefined): Date | null {
    if (value === null || value === undefined) return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
}

function textOrNull(value: string | number | null | undefined): string | null {
    return value === null || value === undefined ? null : String(value);
}

function titleOrFallback(title: string | null | undefined, id: string | number): string {
    return title !== null && title !== undefined && title.trim() !== '' ? title : String(id);
}

function toMetricScores(card: CallCard): VocalAiCallMetricScoreDto[] {
    return (card.metricScore ?? []).flatMap((metric) => {
        if (metric.scoreValue === null || metric.scoreValue === undefined) return [];
        return [
            {
                metricId: String(metric.metricId),
                metricGroupId: textOrNull(metric.metricGroupId),
                metricTitle: metric.title ?? null,
                scoreValue: metric.scoreValue,
                maxScore: metric.maxScore ?? 0,
                isSumScore: metric.isSumScore ?? false,
                reason: metric.reason ?? null,
                recommendations: metric.recommendations ?? null,
                isException: metric.isException ?? false,
                citations: metric.citations ?? [],
                editedBy: textOrNull(metric.editedBy),
                editedAt: toDate(metric.editedAt),
            },
        ];
    });
}

function toTags(card: CallCard): VocalAiCallTagDto[] {
    return (card.tags ?? []).flatMap((tag) =>
        (tag.values ?? []).map((value) => ({
            tagId: String(tag.id),
            tagValueId: String(value.id),
            tagTitle: tag.title ?? null,
            tagValueText: textOrNull(value.value),
        })),
    );
}

function toSummaries(card: CallCard): VocalAiCallSummaryItemDto[] {
    return (card.summaries ?? []).flatMap((summary) =>
        summary.summary === null || summary.summary === undefined
            ? []
            : [
                  {
                      summaryTypeId: String(summary.id),
                      summaryTitle: summary.title ?? null,
                      summaryText: summary.summary,
                  },
              ],
    );
}

/** API отдаёт дробные секунды (367.85), колонка `duration_seconds` целочисленная. */
function toWholeSeconds(value: number | null | undefined): number | null {
    return value === null || value === undefined ? null : Math.round(value);
}

export function toCallCardDto(card: CallCard, projectId: string): VocalAiCallCardDto {
    const file = card.fileInfo ?? null;
    const speech = CallSpeechStats.fromApi(card);
    return {
        callId: new CallId(card.id),
        projectId,
        spaceId: card.spaceId ?? null,
        managerExternalId: card.managerId ?? null,
        manager: card.manager ?? null,
        client: card.client ?? null,
        callType: card.callType ?? null,
        connectionTitle: card.connectionTitle ?? null,
        callCreatedAt: toDate(card.createdAt),
        callCompletedAt: toDate(card.callCompletedAt),
        scoredAt: toDate(card.scoredAt),
        rescoredAt: toDate(card.rescoredAt),
        mark: card.mark ?? null,
        totalScore: card.totalScore?.score ?? null,
        maxScore: card.totalScore?.maxScore ?? null,
        file: {
            fileId: textOrNull(file?.id),
            name: file?.name ?? null,
            extension: file?.extension ?? null,
            sizeKb: file?.size_kb ?? null,
            durationSeconds: toWholeSeconds(file?.duration_seconds),
            isDeleted: file?.is_deleted ?? false,
        },
        speech: {
            managerSpeed: speech.managerSpeed,
            managerPart: speech.managerPart,
            clientSpeed: speech.clientSpeed,
            clientPart: speech.clientPart,
        },
        emotions: card.emotions ?? null,
        isTranscription: card.isTranscription ?? false,
        isScored: card.isScored ?? false,
        transcriptionFailedAttempts: card.transcriptionFailedAttempts ?? 0,
        fields: [
            card.field1 ?? null,
            card.field2 ?? null,
            card.field3 ?? null,
            card.field4 ?? null,
            card.field5 ?? null,
            card.field6 ?? null,
        ],
        fieldAi: card.fieldAi ?? null,
        additionalFields: card.additionalFields ?? null,
        callMetadata: card.callMetadata ?? null,
        metricScores: toMetricScores(card),
        tags: toTags(card),
        summaries: toSummaries(card),
    };
}

export function toCallDetailDto(
    detail: CallDetailResponse,
    projectId: string,
): VocalAiCallDetailDto {
    const card = toCallCardDto(detail, projectId);
    const groupScores: VocalAiCallGroupScoreDto[] = (detail.groups ?? []).flatMap((group) =>
        group.scoreSum === null || group.scoreSum === undefined
            ? []
            : [
                  {
                      groupId: String(group.groupId),
                      groupTitle: group.groupName ?? null,
                      scoreSum: group.scoreSum,
                      scoreSumMax: group.scoreSumMax ?? 0,
                  },
              ],
    );
    const transcriptLines: VocalAiTranscriptLineDto[] = (detail.transcription ?? []).map(
        (line, index) => ({
            lineId: line.id,
            lineIndex: index,
            speakerName: line.speakerName ?? '',
            speakerRole: line.speakerRole === 'manager' ? 'manager' : 'client',
            startTimeSeconds: line.startTime ?? 0,
            endTimeSeconds: line.endTime ?? 0,
            text: line.text ?? '',
        }),
    );
    return { ...card, groupScores, transcriptLines };
}

export function toReferenceCampaign(campaign: CampaignResponse): ReferenceCampaign {
    return ReferenceCampaign.create({
        campaignId: campaign.id,
        title: titleOrFallback(campaign.title, campaign.id),
    });
}

export function toReferenceSpace(space: SpaceResponse, campaignId: number): ReferenceSpace {
    return ReferenceSpace.create({
        spaceId: space.id,
        campaignId,
        title: titleOrFallback(space.title, space.id),
        description: space.description ?? null,
        createdAt: toDate(space.createdAt),
        isActive: space.isActive ?? true,
    });
}

export function defaultProjectSettings(): ProjectSettings {
    return new ProjectSettings({
        isChecklistActive: false,
        connectionId: null,
        connectionTitle: null,
        fieldTitles: {
            field1: null,
            field2: null,
            field3: null,
            field4: null,
            field5: null,
            field6: null,
            fieldAi: null,
        },
        minMetricScore: DEFAULT_MIN_METRIC_SCORE,
        maxMetricScore: DEFAULT_MAX_METRIC_SCORE,
        problemCall: {
            mode: DEFAULT_PROBLEM_CALL_MODE,
            threshold: null,
            unit: DEFAULT_PROBLEM_CALL_UNIT,
        },
    });
}

export function toListedProject(project: ProjectListItem, spaceId: number): ReferenceProject {
    return ReferenceProject.create({
        projectId: String(project.id),
        spaceId,
        title: titleOrFallback(project.title, project.id),
        description: project.description ?? null,
        totalCalls: project.totalCalls ?? null,
        settings: defaultProjectSettings(),
        isActive: project.isActive ?? true,
    });
}

export function toProjectSettings(
    info: ProjectInfo,
    checklist: ChecklistSettings,
): ProjectSettings {
    return new ProjectSettings({
        isChecklistActive: info.isChecklistActive ?? false,
        connectionId: info.connectionId ?? null,
        connectionTitle: info.connectionTitle ?? null,
        fieldTitles: {
            field1: info.connectionField1Title ?? null,
            field2: info.connectionField2Title ?? null,
            field3: info.connectionField3Title ?? null,
            field4: info.connectionField4Title ?? null,
            field5: info.connectionField5Title ?? null,
            field6: info.connectionField6Title ?? null,
            fieldAi: info.connectionFieldAiTitle ?? null,
        },
        minMetricScore: info.minMetricScore ?? DEFAULT_MIN_METRIC_SCORE,
        maxMetricScore: info.maxMetricScore ?? DEFAULT_MAX_METRIC_SCORE,
        problemCall: {
            mode: checklist.problemCallMode ?? DEFAULT_PROBLEM_CALL_MODE,
            threshold: checklist.problemCallThreshold ?? null,
            unit: checklist.problemCallUnit ?? DEFAULT_PROBLEM_CALL_UNIT,
        },
    });
}

export function toProjectReference(
    info: ProjectInfo,
    checklist: ChecklistSettings,
    projectId: string,
): ReferenceProject {
    return ReferenceProject.create({
        projectId,
        spaceId: info.spaceId ?? null,
        title: titleOrFallback(info.title, projectId),
        description: info.description ?? null,
        totalCalls: info.totalCalls ?? null,
        settings: toProjectSettings(info, checklist),
        isActive: info.isActive ?? true,
    });
}

export function toMetricGroup(group: MetricGroupResponse, projectId: string): MetricGroup {
    return MetricGroup.create({
        groupId: String(group.id),
        projectId,
        name: titleOrFallback(group.name, group.id),
        color: group.color ?? null,
        isActive: group.isActive ?? true,
    });
}

export function toMetric(metric: MetricResponse, projectId: string): Metric {
    return Metric.create({
        metricId: String(metric.id),
        projectId,
        groupId: textOrNull(metric.metricGroupId),
        title: titleOrFallback(metric.title, metric.id),
        description: metric.description ?? null,
        examples: metric.examples ?? null,
        recommendationsPrompt: metric.recommendations ?? null,
        exceptions: metric.exceptions ?? null,
        color: metric.color ?? null,
        minScore: metric.minScore ?? DEFAULT_MIN_METRIC_SCORE,
        maxScore: metric.maxScore ?? DEFAULT_MAX_METRIC_SCORE,
        isSumScore: metric.isSumScore ?? false,
        isRecommendationsActive: metric.isRecommendationsActive ?? false,
        isActive: metric.isActive ?? true,
        createdAt: toDate(metric.createdAt),
        grades: mergeGradesByValue(metric.scores ?? []),
    });
}

/** VocalAI допускает несколько градаций с одним баллом (разные формулировки) — склеиваем описания. */
function mergeGradesByValue(
    scores: readonly { value: number; description?: string | null }[],
): MetricGrade[] {
    const descriptionsByValue = new Map<number, string[]>();
    for (const score of scores) {
        const descriptions = descriptionsByValue.get(score.value) ?? [];
        if (
            score.description !== null &&
            score.description !== undefined &&
            score.description !== ''
        ) {
            descriptions.push(score.description);
        }
        descriptionsByValue.set(score.value, descriptions);
    }
    return [...descriptionsByValue].map(
        ([value, descriptions]) =>
            new MetricGrade({
                value,
                description: descriptions.length > 0 ? descriptions.join('\n\n') : null,
            }),
    );
}

export function toTag(tag: TagResponse, projectId: string): Tag {
    const tagId = String(tag.id);
    return Tag.create({
        tagId,
        projectId,
        title: titleOrFallback(tag.title, tag.id),
        type: tag.type ?? null,
        prompt: tag.prompt ?? null,
        isActive: tag.isActive ?? true,
        isVisibleToManager: tag.isVisibleToManager ?? true,
        createdAt: toDate(tag.createdAt),
        updatedAt: toDate(tag.updatedAt),
        values: (tag.values ?? []).map((value) =>
            TagValue.create({
                tagValueId: String(value.id),
                tagId,
                value: titleOrFallback(textOrNull(value.value), value.id),
                description: value.description ?? null,
                color: value.color ?? null,
                position: value.position ?? null,
                isActive: value.isActive ?? true,
            }),
        ),
    });
}
