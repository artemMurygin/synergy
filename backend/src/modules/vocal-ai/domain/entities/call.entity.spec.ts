import { describe, expect, it } from 'vitest';
import { ArgumentInvalidError } from '../../../../shared/errors';
import { CallCustomFields } from '../value-objects/call-custom-fields.value-object';
import { CallDetailVersion } from '../value-objects/call-detail-version.value-object';
import { CallFileInfo } from '../value-objects/call-file-info.value-object';
import { CallId } from '../value-objects/call-id.value-object';
import { CallSpeechStats } from '../value-objects/call-speech-stats.value-object';
import { Call } from './call.entity';
import { CallGroupScore } from './call-group-score.entity';
import { CallMetricScore } from './call-metric-score.entity';
import { CallSummary } from './call-summary.entity';
import { CallTag } from './call-tag.entity';

const SCORED_AT = new Date('2026-01-01T01:00:00Z');
const RESCORED_AT = new Date('2026-01-02T01:00:00Z');

function createCall(
    overrides: { scoredAt?: Date | null; rescoredAt?: Date | null; isTranscription?: boolean } = {},
): Call {
    return Call.create({
        callId: new CallId(1),
        projectId: 'project-1',
        manager: 'manager-1',
        managerExternalId: 'manager-ext-1',
        client: 'client-1',
        callType: 'incoming',
        connectionTitle: 'Телефония',
        spaceId: 7,
        callCreatedAt: new Date('2026-01-01T00:00:00Z'),
        callCompletedAt: new Date('2026-01-01T00:05:00Z'),
        scoredAt: overrides.scoredAt === undefined ? SCORED_AT : overrides.scoredAt,
        rescoredAt: overrides.rescoredAt === undefined ? null : overrides.rescoredAt,
        durationSeconds: 300,
        mark: '0F0E0D0C-0000-4000-8000-000000000004',
        totalScore: 8,
        maxScore: 10,
        file: new CallFileInfo({
            fileId: 5,
            name: 'a.mp3',
            extension: 'mp3',
            sizeKb: 10,
            durationSeconds: 300,
            isDeleted: false,
        }),
        speech: new CallSpeechStats({
            managerSpeed: 1.6,
            managerPart: 54.5,
            clientSpeed: 1.2,
            clientPart: 45.5,
        }),
        emotions: { positive: 1 },
        isTranscription: overrides.isTranscription ?? true,
        isScored: true,
        transcriptionFailedAttempts: 0,
        customFields: CallCustomFields.empty(),
    });
}

function metricScore(metricId: string, scoreValue: number, callId = 1): CallMetricScore {
    return new CallMetricScore({
        callId,
        metricId,
        metricGroupId: 'g1',
        scoreValue,
        maxScore: 10,
        isSumScore: false,
        reason: null,
        recommendations: null,
        isException: false,
        citations: [11, 12],
        editedBy: 'editor',
        editedAt: new Date('2026-01-03T00:00:00Z'),
    });
}

function groupScore(groupId: string, scoreSum = 5): CallGroupScore {
    return new CallGroupScore({ callId: 1, groupId, scoreSum, scoreSumMax: 10 });
}

function tag(tagId: string, tagValueId: string): CallTag {
    return new CallTag({ callId: 1, tagId, tagValueId });
}

function summary(summaryTypeId: string, summaryText = `text-${summaryTypeId}`): CallSummary {
    return new CallSummary({ callId: 1, summaryTypeId, summaryText });
}

describe('Call', () => {
    it('stores the full card fields', () => {
        const call = createCall();

        expect(call.managerExternalId).toBe('manager-ext-1');
        expect(call.mark).toBe('0F0E0D0C-0000-4000-8000-000000000004');
        expect(call.spaceId).toBe(7);
        expect(call.connectionTitle).toBe('Телефония');
        expect(call.file.fileId).toBe(5);
        expect(call.speech.managerPart).toBe(54.5);
        expect(call.emotions).toEqual({ positive: 1 });
        expect(call.isTranscription).toBe(true);
        expect(call.isScored).toBe(true);
        expect(call.transcriptionFailedAttempts).toBe(0);
        expect(call.customFields.field1).toBeNull();
        expect(call.detailSyncedAt).toBeNull();
        expect(call.detailVersion).toBeNull();
    });

    describe('replaceChildren', () => {
        it('replaces children with the full given set', () => {
            const call = createCall();

            call.replaceChildren(
                [metricScore('m1', 1), metricScore('m2', 2)],
                [groupScore('g1')],
                [tag('t1', 'v1')],
                [summary('s1')],
            );

            expect(call.metricScores.map((score) => score.metricId)).toEqual(['m1', 'm2']);
            expect(call.metricScores[0]?.citations).toEqual([11, 12]);
            expect(call.metricScores[0]?.metricGroupId).toBe('g1');
            expect(call.groupScores.map((score) => score.groupId)).toEqual(['g1']);
            expect(call.tags.map((callTag) => callTag.tagValueId)).toEqual(['v1']);
            expect(call.summaries.map((item) => item.summaryTypeId)).toEqual(['s1']);
        });

        it('drops duplicate metricScores by metricId, keeping the last occurrence', () => {
            const call = createCall();

            call.replaceChildren([metricScore('m1', 1), metricScore('m1', 9)], [], [], []);

            expect(call.metricScores).toHaveLength(1);
            expect(call.metricScores[0]?.scoreValue).toBe(9);
        });

        it('keeps several values of the same tag', () => {
            const call = createCall();

            call.replaceChildren([], [], [tag('t1', 'v1'), tag('t1', 'v2')], []);

            expect(call.tags.map((callTag) => callTag.tagValueId)).toEqual(['v1', 'v2']);
        });

        it('drops duplicate tagValueId', () => {
            const call = createCall();

            call.replaceChildren([], [], [tag('t1', 'v1'), tag('t1', 'v1')], []);

            expect(call.tags).toHaveLength(1);
        });

        it('drops duplicate summaries by summaryTypeId, keeping the last occurrence', () => {
            const call = createCall();

            call.replaceChildren([], [], [], [summary('s1', 'first'), summary('s1', 'second')]);

            expect(call.summaries).toHaveLength(1);
            expect(call.summaries[0]?.summaryText).toBe('second');
        });

        it('fully replaces the previous set instead of merging with it', () => {
            const call = createCall();
            call.replaceChildren(
                [metricScore('m1', 1)],
                [groupScore('g1')],
                [tag('t1', 'v1')],
                [summary('s1')],
            );

            call.replaceChildren(
                [metricScore('m2', 2)],
                [groupScore('g2')],
                [tag('t2', 'v2')],
                [summary('s2')],
            );

            expect(call.metricScores.map((score) => score.metricId)).toEqual(['m2']);
            expect(call.groupScores.map((score) => score.groupId)).toEqual(['g2']);
            expect(call.tags.map((callTag) => callTag.tagValueId)).toEqual(['v2']);
            expect(call.summaries.map((item) => item.summaryTypeId)).toEqual(['s2']);
        });

        it('rejects a child that belongs to a different callId', () => {
            const call = createCall();

            expect(() => {
                call.replaceChildren([metricScore('m1', 1, 2)], [], [], []);
            }).toThrow(ArgumentInvalidError);
        });
    });

    describe('needsDetail', () => {
        it('is true for a new call (nothing stored)', () => {
            expect(createCall().needsDetail(null)).toBe(true);
        });

        it('is true when the scoring version changed', () => {
            const stored = new CallDetailVersion({
                scoredAt: SCORED_AT,
                rescoredAt: null,
                isTranscription: true,
            });

            expect(createCall({ rescoredAt: RESCORED_AT }).needsDetail(stored)).toBe(true);
            expect(createCall({ isTranscription: false }).needsDetail(stored)).toBe(true);
        });

        it('is false when the stored version equals the current one', () => {
            const stored = new CallDetailVersion({
                scoredAt: SCORED_AT,
                rescoredAt: null,
                isTranscription: true,
            });

            expect(createCall().needsDetail(stored)).toBe(false);
        });
    });

    describe('markDetailSynced', () => {
        it('sets the detail sync markers', () => {
            const call = createCall();
            const at = new Date('2026-02-01T00:00:00Z');
            const version = new CallDetailVersion({
                scoredAt: SCORED_AT,
                rescoredAt: null,
                isTranscription: true,
            });

            call.markDetailSynced(at, version);

            expect(call.detailSyncedAt).toEqual(at);
            expect(call.detailVersion?.equals(version)).toBe(true);
            expect(call.needsDetail(version)).toBe(false);
        });
    });
});
