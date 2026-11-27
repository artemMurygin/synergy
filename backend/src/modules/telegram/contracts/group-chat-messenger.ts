import { BaseError } from '../../../shared/errors';

export const GroupChatErrorCode = {
    Transient: 'GROUP_CHAT_TRANSIENT_FAILURE',
    Unavailable: 'GROUP_CHAT_UNAVAILABLE',
    Rejected: 'GROUP_CHAT_REJECTED',
    Permanent: 'GROUP_CHAT_PERMANENT_FAILURE',
} as const;

export interface GroupChatMessage {
    readonly chatId: bigint;
    readonly html: string;
}

export interface SentGroupChatMessage {
    readonly messageId: bigint;
}

/** Temporary failure (network, 5xx, 429): the delivery may be retried later. */
export class GroupChatTransientError extends BaseError {
    readonly code = GroupChatErrorCode.Transient;

    constructor(
        message: string,
        readonly retryAfterMs?: number,
        cause?: Error,
        metadata?: unknown,
    ) {
        super(message, cause, metadata);
    }
}

/** The bot is not in the group, the group is not found or the bot is blocked: no retries. */
export class GroupChatUnavailableError extends BaseError {
    readonly code = GroupChatErrorCode.Unavailable;
}

/** Telegram rejected the message itself: no retries. */
export class GroupChatRejectedError extends BaseError {
    readonly code = GroupChatErrorCode.Rejected;
}

/** Any other failure the adapter did not classify as retryable (conflict, unexpected exception): no retries. */
export class GroupChatPermanentError extends BaseError {
    readonly code = GroupChatErrorCode.Permanent;
}

/** Sends an HTML message to a group chat; the only Telegram port exposed to other modules. */
export abstract class GroupChatMessengerPort {
    abstract send(message: GroupChatMessage): Promise<SentGroupChatMessage>;
}
