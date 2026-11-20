import { toReferenceHints } from '../mappers/call-summary-dto.mapper';
import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { Call } from '../../domain/entities/call.entity';
import { CallGroupScore } from '../../domain/entities/call-group-score.entity';
import { CallMetricScore } from '../../domain/entities/call-metric-score.entity';
import { CallSummary } from '../../domain/entities/call-summary.entity';
import { CallTag } from '../../domain/entities/call-tag.entity';
import { CallTranscript } from '../../domain/entities/call-transcript.entity';
import { CallTranscriptLine } from '../../domain/entities/call-transcript-line.entity';
import { VocalAiCallNotFoundError } from '../../domain/errors';
import { CallRepositoryPort } from '../../domain/ports/call-repository.port';
import {
    type VocalAiCallDetailDto,
    VocalAiGatewayPort,
} from '../../domain/ports/vocal-ai-gateway.port';
import { CallCustomFields } from '../../domain/value-objects/call-custom-fields.value-object';
import { CallDetailVersion } from '../../domain/value-objects/call-detail-version.value-object';
import { CallFileInfo } from '../../domain/value-objects/call-file-info.value-object';
import type { CallId } from '../../domain/value-objects/call-id.value-object';
import { CallSpeechStats } from '../../domain/value-objects/call-speech-stats.value-object';

@Injectable()
export class FetchCallDetailUseCase {
    constructor(
        private readonly vocalAiGateway: VocalAiGatewayPort,
        private readonly callRepository: CallRepositoryPort,
        private readonly logger: PinoLogger,
    ) {
        this.logger.setContext(FetchCallDetailUseCase.name);
    }

    /**
     * Fetches and saves the full detail of one call. VocalAI 404 marks the detail as synced
     * (no retry); any other error is propagated so the queue retries the job.
     */
    async execute(callId: CallId, projectId: string): Promise<void> {
        let dto: VocalAiCallDetailDto;
        try {
            dto = await this.vocalAiGateway.getCallDetail(callId, projectId);
        } catch (error) {
            if (error instanceof VocalAiCallNotFoundError) {
                await this.markNotFound(callId, projectId);
                return;
            }
            throw error;
        }

        const call = this.toCall(dto);
        const transcript = CallTranscript.create({
            callId,
            lines: dto.transcriptLines.map(
                (line) => new CallTranscriptLine({ callId: callId.value, ...line }),
            ),
        });
        transcript.validate();
        this.applyChildren(call, dto, transcript);
        call.markDetailSynced(new Date(), call.currentDetailVersion);
        await this.callRepository.saveDetail(call, transcript);
    }

    private async markNotFound(callId: CallId, projectId: string): Promise<void> {
        const found = await this.callRepository.findByFilter({ callId, projectId, limit: 1 });
        const stored = found.at(0);
        const version =
            stored?.currentDetailVersion ??
            new CallDetailVersion({ scoredAt: null, rescoredAt: null, isTranscription: false });
        await this.callRepository.markDetailSynced(callId, new Date(), version);
        this.logger.warn(
            { callId: callId.value, projectId },
            'VocalAI call detail not found, marked as synced with an empty transcript',
        );
    }

    private applyChildren(call: Call, dto: VocalAiCallDetailDto, transcript: CallTranscript): void {
        const callId = call.callId.value;
        let droppedCitations = 0;
        const metricScores = dto.metricScores.map((score) => {
            const citations = transcript.filterCitations(score.citations);
            droppedCitations += score.citations.length - citations.length;
            return new CallMetricScore({
                callId,
                metricId: score.metricId,
                metricGroupId: score.metricGroupId,
                scoreValue: score.scoreValue,
                maxScore: score.maxScore,
                isSumScore: score.isSumScore,
                reason: score.reason,
                recommendations: score.recommendations,
                isException: score.isException,
                citations,
                editedBy: score.editedBy,
                editedAt: score.editedAt,
            });
        });
        if (droppedCitations > 0) {
            this.logger.warn(
                { callId, projectId: dto.projectId, droppedCitations },
                'Dropped metric citations that refer to foreign transcript lines',
            );
        }
        call.replaceChildren(
            metricScores,
            dto.groupScores.map(
                (score) =>
                    new CallGroupScore({
                        callId,
                        groupId: score.groupId,
                        scoreSum: score.scoreSum,
                        scoreSumMax: score.scoreSumMax,
                    }),
            ),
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
    }

    private toCall(dto: VocalAiCallDetailDto): Call {
        const [field1, field2, field3, field4, field5, field6] = dto.fields;
        return Call.create({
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
            file: new CallFileInfo({ ...dto.file, fileId: toFileId(dto.file.fileId) }),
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
    }
}

function toFileId(fileId: string | null): number | null {
    if (fileId === null) {
        return null;
    }
    const parsed = Number(fileId);
    return Number.isFinite(parsed) ? parsed : null;
}
