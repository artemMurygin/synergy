import type { ChatSystemMessagePostedEvent } from '../../assistant/contracts/chat-system-message-posted.event';
import {
    isScreeningTopic,
    type TranscriptTopic,
} from '../../assistant/contracts/system-message.command';
import { MAX_NOTIFICATION_TITLE_LENGTH, NotificationContent } from './notification-content';
import type { NotificationDraft } from './notification-draft';
import { NotificationTarget } from './notification-target';
import type { NotificationType } from './notification-type';

const ELLIPSIS = '…';

const TITLES: Record<TranscriptTopic, string> = {
    'meeting-transcript.ready': 'Расшифровка готова',
    'meeting-transcript.failed': 'Не удалось расшифровать запись',
};

function titleOf(topic: TranscriptTopic, fileName: string): string {
    const title = `${TITLES[topic]}: ${fileName}`;
    return title.length <= MAX_NOTIFICATION_TITLE_LENGTH
        ? title
        : `${title.slice(0, MAX_NOTIFICATION_TITLE_LENGTH - ELLIPSIS.length)}${ELLIPSIS}`;
}

export class MeetingTranscriptNotificationRule {
    apply(event: ChatSystemMessagePostedEvent): NotificationDraft[] {
        const { topic, subject } = event.topicSubject;
        if (isScreeningTopic(topic) || !('fileName' in subject)) return [];
        const type: NotificationType = topic;
        return [
            {
                recipientId: event.ownerId,
                type,
                content: NotificationContent.of({
                    title: titleOf(topic, subject.fileName),
                    body: subject.fileName,
                }),
                target: NotificationTarget.of({ type: 'chat', id: event.sessionId }),
                actorId: null,
            },
        ];
    }
}
