import { describe, expect, it } from 'vitest';
import { ChatSystemMessagePostedEvent } from '../../assistant/contracts/chat-system-message-posted.event';
import { MAX_NOTIFICATION_TITLE_LENGTH } from './notification-content';
import { ResumeScreeningNotificationRule } from './resume-screening-notification.rule';

const CHAT_ID = '7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const TITLE = '№42 Менеджеры ВЭД';

function posted(
    topic: 'resume-screening.completed' | 'resume-screening.failed' | 'resume-screening.cancelled',
    title = TITLE,
): ChatSystemMessagePostedEvent {
    return new ChatSystemMessagePostedEvent({
        aggregateId: CHAT_ID,
        ownerId: 'owner-id',
        messageId: 42,
        topic,
        subject: { screeningId: 'scr-1', title },
    });
}

describe('ResumeScreeningNotificationRule', () => {
    const rule = new ResumeScreeningNotificationRule();

    it('drafts resume-screening.completed for the owner with a link to the chat', () => {
        const [draft, ...rest] = rule.apply(posted('resume-screening.completed'));

        expect(rest).toEqual([]);
        expect(draft.recipientId).toBe('owner-id');
        expect(draft.type).toBe('resume-screening.completed');
        expect(draft.content.title).toBe(`Отбор резюме завершён: ${TITLE}`);
        expect(draft.content.body).toBe(TITLE);
        expect(draft.target.type).toBe('chat');
        expect(draft.target.id).toBe(CHAT_ID);
        expect(draft.actorId).toBeNull();
    });

    it('drafts resume-screening.failed for a failed task', () => {
        const [draft] = rule.apply(posted('resume-screening.failed'));

        expect(draft.type).toBe('resume-screening.failed');
        expect(draft.content.title).toBe(`Отбор резюме не завершён: ${TITLE}`);
        expect(draft.content.body).toBe(TITLE);
        expect(draft.target.type).toBe('chat');
    });

    it('drafts nothing for a cancelled task', () => {
        expect(rule.apply(posted('resume-screening.cancelled'))).toEqual([]);
    });

    it('shortens the title of a very long task name to the limit', () => {
        const [draft] = rule.apply(posted('resume-screening.completed', `№42 ${'а'.repeat(300)}`));

        expect(draft.content.title.length).toBe(MAX_NOTIFICATION_TITLE_LENGTH);
        expect(draft.content.title.endsWith('…')).toBe(true);
    });
});
