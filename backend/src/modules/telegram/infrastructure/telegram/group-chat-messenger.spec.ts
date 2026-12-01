import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
    GroupChatMessengerPort,
    GroupChatPermanentError,
    GroupChatRejectedError,
    GroupChatTransientError,
    GroupChatUnavailableError,
} from '../../contracts/group-chat-messenger';
import { BotApiStub } from '../../testing/bot-api-stub';
import { TEST_BOT_TOKEN, testTelegramSettings } from '../../testing/telegram-settings.fixture';
import { BotApiClient } from './bot-api-client';
import { TelegramGroupChatMessenger } from './group-chat-messenger';

const CHAT_ID = -1001234567890n;

describe('TelegramGroupChatMessenger', () => {
    let stub: BotApiStub;
    let messenger: TelegramGroupChatMessenger;

    beforeAll(async () => {
        stub = await BotApiStub.start();
        messenger = new TelegramGroupChatMessenger(
            new BotApiClient(testTelegramSettings({ apiBaseUrl: stub.baseUrl })),
        );
    });

    afterEach(() => {
        stub.reset();
    });

    afterAll(async () => {
        await stub.stop();
    });

    it('implements the group chat port', () => {
        expect(messenger).toBeInstanceOf(GroupChatMessengerPort);
    });

    it('sends the HTML to the group and returns the message id', async () => {
        stub.respond('sendMessage', {
            status: 200,
            body: { ok: true, result: { message_id: 42 } },
        });

        await expect(messenger.send({ chatId: CHAT_ID, html: '<b>Сводка</b>' })).resolves.toEqual({
            messageId: 42n,
        });
        expect(stub.requestsOf('sendMessage')[0]).toEqual({
            token: TEST_BOT_TOKEN,
            method: 'sendMessage',
            body: { chat_id: '-1001234567890', text: '<b>Сводка</b>', parse_mode: 'HTML' },
        });
    });

    it('maps a 5xx answer to a transient error', async () => {
        stub.respond('sendMessage', {
            status: 502,
            body: { ok: false, error_code: 502, description: 'Bad Gateway' },
        });

        const error = await messenger.send({ chatId: CHAT_ID, html: 'x' }).catch((e: unknown) => e);
        expect(error).toBeInstanceOf(GroupChatTransientError);
        expect((error as GroupChatTransientError).retryAfterMs).toBeUndefined();
    });

    it('maps a network failure to a transient error', async () => {
        const dead = new TelegramGroupChatMessenger(
            new BotApiClient(testTelegramSettings({ apiBaseUrl: 'http://127.0.0.1:1' })),
        );

        await expect(dead.send({ chatId: CHAT_ID, html: 'x' })).rejects.toBeInstanceOf(
            GroupChatTransientError,
        );
    });

    it('maps 429 to a transient error with retry_after in milliseconds', async () => {
        stub.respond('sendMessage', {
            status: 429,
            body: {
                ok: false,
                error_code: 429,
                description: 'Too Many Requests',
                parameters: { retry_after: 7 },
            },
        });

        const error = await messenger.send({ chatId: CHAT_ID, html: 'x' }).catch((e: unknown) => e);
        expect(error).toBeInstanceOf(GroupChatTransientError);
        expect((error as GroupChatTransientError).retryAfterMs).toBe(7000);
    });

    it('maps 429 without retry_after to a transient error without a delay', async () => {
        stub.respond('sendMessage', {
            status: 429,
            body: { ok: false, error_code: 429, description: 'Too Many Requests' },
        });

        const error = await messenger.send({ chatId: CHAT_ID, html: 'x' }).catch((e: unknown) => e);
        expect(error).toBeInstanceOf(GroupChatTransientError);
        expect((error as GroupChatTransientError).retryAfterMs).toBeUndefined();
    });

    it('maps chat not found to an unavailable error', async () => {
        stub.respond('sendMessage', {
            status: 400,
            body: { ok: false, error_code: 400, description: 'Bad Request: chat not found' },
        });

        await expect(messenger.send({ chatId: CHAT_ID, html: 'x' })).rejects.toBeInstanceOf(
            GroupChatUnavailableError,
        );
    });

    it('maps forbidden (bot kicked or blocked) to an unavailable error', async () => {
        stub.respond('sendMessage', {
            status: 403,
            body: { ok: false, error_code: 403, description: 'Forbidden: bot was kicked' },
        });

        await expect(messenger.send({ chatId: CHAT_ID, html: 'x' })).rejects.toBeInstanceOf(
            GroupChatUnavailableError,
        );
    });

    it('maps other 400 answers to a rejected error', async () => {
        stub.respond('sendMessage', {
            status: 400,
            body: { ok: false, error_code: 400, description: 'Bad Request: message is too long' },
        });

        await expect(messenger.send({ chatId: CHAT_ID, html: 'x' })).rejects.toBeInstanceOf(
            GroupChatRejectedError,
        );
    });

    it('maps unparsable HTML entities to a rejected error', async () => {
        stub.respond('sendMessage', {
            status: 400,
            body: { ok: false, error_code: 400, description: "Bad Request: can't parse entities" },
        });

        await expect(messenger.send({ chatId: CHAT_ID, html: '<b>' })).rejects.toBeInstanceOf(
            GroupChatRejectedError,
        );
    });

    it('maps 409 (conflict) to a permanent error', async () => {
        stub.respond('sendMessage', {
            status: 409,
            body: { ok: false, error_code: 409, description: 'Conflict: something' },
        });

        await expect(messenger.send({ chatId: CHAT_ID, html: 'x' })).rejects.toBeInstanceOf(
            GroupChatPermanentError,
        );
    });

    it('maps an unexpected client exception to a permanent error', async () => {
        const broken = new TelegramGroupChatMessenger({
            sendMessage: () => Promise.reject(new TypeError('boom')),
        } as unknown as BotApiClient);

        const error = await broken.send({ chatId: CHAT_ID, html: 'x' }).catch((e: unknown) => e);
        expect(error).toBeInstanceOf(GroupChatPermanentError);
        expect((error as Error).message).toBe('boom');
    });
});
