import { Injectable } from '@nestjs/common';
import type { CallGroupScore } from '../../domain/entities/call-group-score.entity';
import type { CallMetricScore } from '../../domain/entities/call-metric-score.entity';
import type { CallSummary } from '../../domain/entities/call-summary.entity';
import type { CallTag } from '../../domain/entities/call-tag.entity';
import { CallNotFoundError } from '../../domain/errors';
import { CallRepositoryPort } from '../../domain/ports/call-repository.port';
import { CallId } from '../../domain/value-objects/call-id.value-object';

export interface NamedMetricScore {
    score: CallMetricScore;
    title: string | null;
}

export interface NamedGroupScore {
    score: CallGroupScore;
    name: string | null;
}

export interface NamedCallTag {
    tag: CallTag;
    title: string | null;
    value: string | null;
    description: string | null;
}

export interface NamedCallSummary {
    summary: CallSummary;
    title: string | null;
}

export interface CallDetailView {
    callId: CallId;
    projectId: string;
    manager: string | null;
    client: string | null;
    callType: string | null;
    totalScore: number | null;
    maxScore: number | null;
    metricScores: readonly NamedMetricScore[];
    groupScores: readonly NamedGroupScore[];
    tags: readonly NamedCallTag[];
    summaries: readonly NamedCallSummary[];
}

/** Call detail without the transcript; names are taken from the reference data. */
@Injectable()
export class GetCallDetailUseCase {
    constructor(private readonly callRepository: CallRepositoryPort) {}

    async execute(callId: CallId): Promise<CallDetailView> {
        const call = (await this.callRepository.findByFilter({ callId, limit: 1 })).at(0);
        if (call === undefined) {
            throw new CallNotFoundError(callId);
        }
        const names = await this.callRepository.findReferenceNames(callId);

        return {
            callId: call.callId,
            projectId: call.projectId,
            manager: call.manager,
            client: call.client,
            callType: call.callType,
            totalScore: call.totalScore,
            maxScore: call.maxScore,
            metricScores: call.metricScores.map((score) => ({
                score,
                title: names.metricTitles.get(score.metricId) ?? null,
            })),
            groupScores: call.groupScores.map((score) => ({
                score,
                name: names.groupNames.get(score.groupId) ?? null,
            })),
            tags: call.tags.map((tag) => {
                const value = names.tagValues.get(tag.tagValueId);
                return {
                    tag,
                    title: names.tagTitles.get(tag.tagId) ?? null,
                    value: value?.value ?? null,
                    description: value?.description ?? null,
                };
            }),
            summaries: call.summaries.map((summary) => ({
                summary,
                title: names.summaryTitles.get(summary.summaryTypeId) ?? null,
            })),
        };
    }
}
