import type { CallId } from '../value-objects/call-id.value-object';
import type { SyncWindow } from '../value-objects/sync-window.value-object';
import type { ProjectReferenceSnapshot } from '../entities/reference/project-reference-snapshot';
import type { ReferenceCampaign } from '../entities/reference/reference-campaign.entity';
import type { ReferenceProject } from '../entities/reference/reference-project.entity';
import type { ReferenceSpace } from '../entities/reference/reference-space.entity';

export interface VocalAiLoginCredentials {
    username: string;
    password: string;
}

export interface VocalAiSession {
    accessToken: string;
    refreshToken: string;
    expiresAt: Date;
}

export interface VocalAiCallFileDto {
    fileId: string | null;
    name: string | null;
    extension: string | null;
    sizeKb: number | null;
    durationSeconds: number | null;
    isDeleted: boolean;
}

export interface VocalAiCallSpeechDto {
    managerSpeed: number | null;
    managerPart: number | null;
    clientSpeed: number | null;
    clientPart: number | null;
}

export interface VocalAiCallMetricScoreDto {
    metricId: string;
    metricGroupId: string | null;
    metricTitle: string | null;
    scoreValue: number;
    maxScore: number;
    isSumScore: boolean;
    reason: string | null;
    recommendations: string | null;
    isException: boolean;
    citations: readonly number[];
    editedBy: string | null;
    editedAt: Date | null;
}

export interface VocalAiCallGroupScoreDto {
    groupId: string;
    groupTitle: string | null;
    scoreSum: number;
    scoreSumMax: number;
}

export interface VocalAiCallTagDto {
    tagId: string;
    tagValueId: string;
    tagTitle: string | null;
    tagValueText: string | null;
}

export interface VocalAiCallSummaryItemDto {
    summaryTypeId: string;
    summaryTitle: string | null;
    summaryText: string;
}

export interface VocalAiTranscriptLineDto {
    lineId: number;
    lineIndex: number;
    speakerName: string;
    speakerRole: 'manager' | 'client';
    startTimeSeconds: number;
    endTimeSeconds: number;
    text: string;
}

/** A call card as returned by the list endpoint (no transcription, no group scores). */
export interface VocalAiCallCardDto {
    callId: CallId;
    projectId: string;
    spaceId: number | null;
    managerExternalId: string | null;
    manager: string | null;
    client: string | null;
    callType: string | null;
    connectionTitle: string | null;
    callCreatedAt: Date | null;
    callCompletedAt: Date | null;
    scoredAt: Date | null;
    rescoredAt: Date | null;
    mark: number | null;
    totalScore: number | null;
    maxScore: number | null;
    file: VocalAiCallFileDto;
    speech: VocalAiCallSpeechDto;
    emotions: unknown;
    isTranscription: boolean;
    isScored: boolean;
    transcriptionFailedAttempts: number;
    fields: readonly (string | null)[];
    fieldAi: string | null;
    additionalFields: Record<string, unknown> | null;
    callMetadata: Record<string, unknown> | null;
    metricScores: readonly VocalAiCallMetricScoreDto[];
    tags: readonly VocalAiCallTagDto[];
    summaries: readonly VocalAiCallSummaryItemDto[];
}

/** Full call detail: the card plus transcription and group scores. */
export interface VocalAiCallDetailDto extends VocalAiCallCardDto {
    groupScores: readonly VocalAiCallGroupScoreDto[];
    transcriptLines: readonly VocalAiTranscriptLineDto[];
}

/** Which date the window filters by: when the call happened, or when it was scored/rescored. */
export type VocalAiListCallsWindowKind = 'callWindow' | 'scoreWindow';

export abstract class VocalAiGatewayPort {
    abstract login(credentials: VocalAiLoginCredentials): Promise<VocalAiSession>;

    abstract refreshToken(session: VocalAiSession): Promise<VocalAiSession>;

    abstract listCampaigns(): Promise<ReferenceCampaign[]>;

    abstract listSpaces(campaignId: number): Promise<ReferenceSpace[]>;

    abstract listProjects(spaceId: number): Promise<ReferenceProject[]>;

    abstract getProjectReference(projectId: string): Promise<ProjectReferenceSnapshot>;

    abstract listCalls(
        projectId: string,
        window: SyncWindow,
        windowKind: VocalAiListCallsWindowKind,
    ): Promise<VocalAiCallCardDto[]>;

    /** Rejects with `VocalAiCallNotFoundError` when VocalAI answers 404. */
    abstract getCallDetail(callId: CallId, projectId: string): Promise<VocalAiCallDetailDto>;
}
