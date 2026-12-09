import type { ChatSystemMessagePostedEvent } from '../../assistant/contracts/chat-system-message-posted.event';
import { MAX_NOTIFICATION_TITLE_LENGTH, NotificationContent } from './notification-content';
import type { NotificationDraft } from './notification-draft';
import { NotificationTarget } from './notification-target';
import type { NotificationType } from './notification-type';

const ELLIPSIS = '…';

const TYPES: Partial<Record<string, NotificationType>> = {
    'resume-screening.completed': 'resume-screening.completed',
    'resume-screening.failed': 'resume-screening.failed',
};

const TITLES: Partial<Record<string, string>> = {
    'resume-screening.completed': 'Отбор резюме завершён',
    'resume-screening.failed': 'Отбор резюме не завершён',
};

function fit(title: string): string {
    return title.length <= MAX_NOTIFICATION_TITLE_LENGTH
        ? title
        : `${title.slice(0, MAX_NOTIFICATION_TITLE_LENGTH - ELLIPSIS.length)}${ELLIPSIS}`;
}

/**
 * The owner of a screening task gets a notification about its outcome. The subject title carries
 * the number and the name of the task; no candidate summaries or resume links get here.
 * A cancelled task is not notified: the owner did it himself.
 */
export class ResumeScreeningNotificationRule {
    apply(event: ChatSystemMessagePostedEvent): NotificationDraft[] {
        const { topic, subject } = event.topicSubject;
        const type = TYPES[topic];
        const heading = TITLES[topic];
        if (type === undefined || heading === undefined || !('screeningId' in subject)) return [];
        return [
            {
                recipientId: event.ownerId,
                type,
                content: NotificationContent.of({
                    title: fit(`${heading}: ${subject.title}`),
                    body: subject.title,
                }),
                target: NotificationTarget.of({ type: 'chat', id: event.sessionId }),
                actorId: null,
            },
        ];
    }
}
