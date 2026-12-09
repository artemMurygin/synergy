import { describe, expect, it } from 'vitest';
import { SYSTEM_MESSAGE_TOPICS, systemMessageCommandSchema } from './system-message.command';

const base = {
    sessionId: 's-1',
    ownerId: 'o-1',
    text: 'текст',
    attachments: [],
    dedupKey: 'k-1',
};

describe('systemMessageCommandSchema', () => {
    it('lists the transcript and screening topics', () => {
        expect(SYSTEM_MESSAGE_TOPICS).toEqual([
            'meeting-transcript.ready',
            'meeting-transcript.failed',
            'resume-screening.completed',
            'resume-screening.failed',
            'resume-screening.cancelled',
        ]);
    });

    it('accepts a transcript topic with a file subject', () => {
        const command = {
            ...base,
            topic: 'meeting-transcript.ready',
            subject: { fileId: 'f-1', fileName: 'встреча.m4a' },
        };
        expect(systemMessageCommandSchema.parse(command)).toEqual(command);
    });

    it.each(['completed', 'failed', 'cancelled'])(
        'accepts resume-screening.%s with a screening subject',
        (status) => {
            const command = {
                ...base,
                topic: `resume-screening.${status}`,
                subject: { screeningId: 'scr-1', title: '№42 Менеджеры ВЭД' },
            };
            expect(systemMessageCommandSchema.parse(command)).toEqual(command);
        },
    );

    it('rejects a subject of the wrong kind for the topic', () => {
        expect(
            systemMessageCommandSchema.safeParse({
                ...base,
                topic: 'resume-screening.completed',
                subject: { fileId: 'f-1', fileName: 'a.m4a' },
            }).success,
        ).toBe(false);
        expect(
            systemMessageCommandSchema.safeParse({
                ...base,
                topic: 'meeting-transcript.ready',
                subject: { screeningId: 'scr-1', title: 'x' },
            }).success,
        ).toBe(false);
    });
});
