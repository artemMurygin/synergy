import { Injectable } from '@nestjs/common';
import {
    GroupChatMessengerPort,
    GroupChatPermanentError,
    GroupChatRejectedError,
    GroupChatTransientError,
    GroupChatUnavailableError,
    type GroupChatMessage,
    type SentGroupChatMessage,
} from '../../contracts/group-chat-messenger';
import {
    BotApiRateLimitedError,
    ChatUnavailableError,
    BotApiRejectedError,
    TransientDeliveryError,
} from '../../application/errors';
import { BotApiClient } from './bot-api-client';

@Injectable()
export class TelegramGroupChatMessenger extends GroupChatMessengerPort {
    constructor(private readonly client: BotApiClient) {
        super();
    }

    async send(message: GroupChatMessage): Promise<SentGroupChatMessage> {
        try {
            return await this.client.sendMessage(message.chatId, message.html);
        } catch (error: unknown) {
            throw mapError(error);
        }
    }
}

function mapError(error: unknown): Error {
    const cause = error instanceof Error ? error : undefined;
    const text = cause?.message ?? 'unknown error';
    if (error instanceof BotApiRateLimitedError) {
        return new GroupChatTransientError(
            text,
            error.retryAfterMs ?? undefined,
            error,
            error.metadata,
        );
    }
    if (error instanceof TransientDeliveryError) {
        return new GroupChatTransientError(text, undefined, error, error.metadata);
    }
    if (error instanceof ChatUnavailableError) {
        return new GroupChatUnavailableError(text, error, error.metadata);
    }
    if (error instanceof BotApiRejectedError) {
        return new GroupChatRejectedError(text, cause);
    }
    // Всё, что не отнесено к повторяемым (409, непредвиденное исключение клиента), — постоянная ошибка.
    return new GroupChatPermanentError(text, cause);
}
