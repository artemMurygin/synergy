import { z } from 'zod';
import { DomainEvent, type DomainEventProps } from '../../../shared/ddd';
import {
    topicSubjectSchema,
    type SystemMessageSubject,
    type SystemMessageTopic,
    type TopicSubject,
} from './system-message.command';

export const CHAT_SYSTEM_MESSAGE_POSTED_EVENT_TYPE = 'chat.system-message-posted';

/** Without the message text: notifications build their own title from the topic and subject. */
export const chatSystemMessagePostedPayloadSchema = z
    .object({
        ownerId: z.string().min(1),
        messageId: z.number().int().positive(),
    })
    .and(topicSubjectSchema);

export type ChatSystemMessagePostedPayload = z.infer<typeof chatSystemMessagePostedPayloadSchema>;

/** A system message was added to a chat; the aggregate is the chat session. */
export class ChatSystemMessagePostedEvent extends DomainEvent {
    readonly ownerId: string;

    readonly messageId: number;

    readonly topic: SystemMessageTopic;

    readonly subject: SystemMessageSubject;

    constructor(props: DomainEventProps<ChatSystemMessagePostedPayload>) {
        super(props);
        this.ownerId = props.ownerId;
        this.messageId = props.messageId;
        this.topic = props.topic;
        this.subject = props.subject;
    }

    /** Topic with its own kind of subject: narrows `subject` by checking `topic`. */
    get topicSubject(): TopicSubject {
        return { topic: this.topic, subject: this.subject } as TopicSubject;
    }

    get sessionId(): string {
        return this.aggregateId;
    }
}
