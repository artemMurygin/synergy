import { Injectable } from '@nestjs/common';
import type { DomainEvent } from '../../../shared/ddd';
import type { EventSubscriber } from '../../../shared/outbox/application/domain-event-registry';
import { ChatSystemMessagePostedEvent } from '../../assistant/contracts/chat-system-message-posted.event';
import { isScreeningTopic } from '../../assistant/contracts/system-message.command';
import { MeetingTranscriptNotificationRule } from '../domain/meeting-transcript-notification.rule';
import { ResumeScreeningNotificationRule } from '../domain/resume-screening-notification.rule';
import { CreateNotificationsUseCase } from './create-notifications.use-case';
import { UnexpectedSourceEventError } from './task-created.subscriber';

export const CHAT_SYSTEM_MESSAGE_SUBSCRIBER = 'notifications.chat-system-message';

/**
 * A system message about a transcription or a screening was posted into a chat: the owner gets a notification
 * linked to that chat. No message posted means no event, so no notification either.
 */
@Injectable()
export class ChatSystemMessagePostedSubscriber implements EventSubscriber {
    readonly name = CHAT_SYSTEM_MESSAGE_SUBSCRIBER;

    private readonly transcriptRule = new MeetingTranscriptNotificationRule();

    private readonly screeningRule = new ResumeScreeningNotificationRule();

    constructor(private readonly createNotifications: CreateNotificationsUseCase) {}

    async handle(event: DomainEvent): Promise<void> {
        if (!(event instanceof ChatSystemMessagePostedEvent)) {
            throw new UnexpectedSourceEventError(
                'Subscriber expects ChatSystemMessagePostedEvent',
                undefined,
                { subscriber: this.name, eventClass: event.constructor.name },
            );
        }
        const drafts = isScreeningTopic(event.topic)
            ? this.screeningRule.apply(event)
            : this.transcriptRule.apply(event);
        if (drafts.length === 0) return;
        await this.createNotifications.execute(event.id, drafts);
    }
}
