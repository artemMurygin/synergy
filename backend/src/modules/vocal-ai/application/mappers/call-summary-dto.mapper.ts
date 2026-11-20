import { Call, type CallReferenceHints } from '../../domain/entities/call.entity';
import { CallGroupScore } from '../../domain/entities/call-group-score.entity';
import { CallMetricScore } from '../../domain/entities/call-metric-score.entity';
import { CallSummary } from '../../domain/entities/call-summary.entity';
import { CallTag } from '../../domain/entities/call-tag.entity';
import { CallTranscriptLine } from '../../domain/entities/call-transcript-line.entity';
import { CallTranscript } from '../../domain/entities/call-transcript.entity';
import type {
    VocalAiCallCardDto,
    VocalAiCallDetailDto,
} from '../../domain/ports/vocal-ai-gateway.port';
import { CallCustomFields } from '../../domain/value-objects/call-custom-fields.value-object';
import { CallFileInfo } from '../../domain/value-objects/call-file-info.value-object';
import { CallSpeechStats } from '../../domain/value-objects/call-speech-stats.value-object';

function parseFileId(fileId: string | null): number | null {
    if (fileId === null) return null;
    const parsed = Number(fileId);
    return Number.isFinite(parsed) ? parsed : null;
}

function titleMap<T>(
    items: readonly T[],
    getId: (item: T) => string,
    getTitle: (item: T) => string | null,
): Map<string, string> {
    const result = new Map<string, string>();
    for (const item of items) {
        const title = getTitle(item);
        if (title !== null && title.trim() !== '') result.set(getId(item), title);
    }
    return result;
}

/** Названия справочных записей из данных звонка (для создания отсутствующих записей). */
export function toReferenceHints(dto: VocalAiCallCardDto): CallReferenceHints {
    const groups = 'groupScores' in dto ? (dto as VocalAiCallDetailDto).groupScores : [];
    return {
        metricTitles: titleMap(
            dto.metricScores,
            (m) => m.metricId,
            (m) => m.metricTitle,
        ),
        groupNames: titleMap(
            groups,
            (g) => g.groupId,
            (g) => g.groupTitle,
        ),
        tagTitles: titleMap(
            dto.tags,
            (t) => t.tagId,
            (t) => t.tagTitle,
        ),
        tagValueTexts: titleMap(
            dto.tags,
            (t) => t.tagValueId,
            (t) => t.tagValueText,
        ),
        summaryTitles: titleMap(
            dto.summaries,
            (s) => s.summaryTypeId,
            (s) => s.summaryTitle,
        ),
    };
}

export function toCall(dto: VocalAiCallCardDto): Call {
    const callId = dto.callId.value;
    const [field1, field2, field3, field4, field5, field6] = dto.fields;
    const call = Call.create({
        callId: dto.callId,
        projectId: dto.projectId,
        referenceHints: toReferenceHints(dto),
        manager: dto.manager,
        managerExternalId: dto.managerExternalId,
        client: dto.client,
        callType: dto.callType,
        connectionTitle: dto.connectionTitle,
        spaceId: dto.spaceId,
        callCreatedAt: dto.callCreatedAt,
        callCompletedAt: dto.callCompletedAt,
        scoredAt: dto.scoredAt,
        rescoredAt: dto.rescoredAt,
        durationSeconds: dto.file.durationSeconds,
        mark: dto.mark,
        totalScore: dto.totalScore,
        maxScore: dto.maxScore,
        file: new CallFileInfo({ ...dto.file, fileId: parseFileId(dto.file.fileId) }),
        speech: new CallSpeechStats(dto.speech),
        emotions: dto.emotions,
        isTranscription: dto.isTranscription,
        isScored: dto.isScored,
        transcriptionFailedAttempts: dto.transcriptionFailedAttempts,
        customFields: new CallCustomFields({
            field1,
            field2,
            field3,
            field4,
            field5,
            field6,
            fieldAi: dto.fieldAi,
            additionalFields: dto.additionalFields,
            callMetadata: dto.callMetadata,
        }),
    });
    call.replaceChildren(
        dto.metricScores.map(
            (score) =>
                new CallMetricScore({
                    callId,
                    metricId: score.metricId,
                    metricGroupId: score.metricGroupId,
                    scoreValue: score.scoreValue,
                    maxScore: score.maxScore,
                    isSumScore: score.isSumScore,
                    reason: score.reason,
                    recommendations: score.recommendations,
                    isException: score.isException,
                    citations: score.citations,
                    editedBy: score.editedBy,
                    editedAt: score.editedAt,
                }),
        ),
        [],
        dto.tags.map(
            (tag) => new CallTag({ callId, tagId: tag.tagId, tagValueId: tag.tagValueId }),
        ),
        dto.summaries.map(
            (summary) =>
                new CallSummary({
                    callId,
                    summaryTypeId: summary.summaryTypeId,
                    summaryText: summary.summaryText,
                }),
        ),
    );
    return call;
}

export function toCallWithTranscript(dto: VocalAiCallDetailDto): {
    call: Call;
    transcript: CallTranscript;
} {
    const call = toCall(dto);
    const callId = dto.callId.value;
    call.replaceChildren(
        call.metricScores,
        dto.groupScores.map(
            (group) =>
                new CallGroupScore({
                    callId,
                    groupId: group.groupId,
                    scoreSum: group.scoreSum,
                    scoreSumMax: group.scoreSumMax,
                }),
        ),
        call.tags,
        call.summaries,
    );
    const transcript = CallTranscript.create({
        callId: dto.callId,
        lines: dto.transcriptLines.map((line) => new CallTranscriptLine({ ...line, callId })),
    });
    return { call, transcript };
}
