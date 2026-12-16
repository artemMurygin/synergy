import { describe, expect, it } from 'vitest';
import { InMemoryTelegramLinkRepository } from '../../application/test-doubles';
import { TelegramRecipientLookupPort } from '../../contracts/telegram-recipient-lookup';
import { TelegramIdentity } from '../../domain/telegram-identity';
import { TelegramLink } from '../../domain/telegram-link';
import { TelegramRecipientLookup } from './telegram-recipient-lookup';

const NOW = new Date('2026-03-01T10:00:00.000Z');
const CHAT_ID = 9_007_199_254_740_993n;

function setup(): { lookup: TelegramRecipientLookup; links: InMemoryTelegramLinkRepository } {
    const links = new InMemoryTelegramLinkRepository();
    return { lookup: new TelegramRecipientLookup(links), links };
}

const link = (userId: string): TelegramLink =>
    TelegramLink.link(
        userId,
        TelegramIdentity.of({ telegramUserId: 5n, chatId: CHAT_ID, username: null }),
        NOW,
    );

describe('TelegramRecipientLookup', () => {
    it('implements the lookup port', () => {
        expect(setup().lookup).toBeInstanceOf(TelegramRecipientLookupPort);
    });

    it('returns null when the user has no link', async () => {
        await expect(setup().lookup.findByUserId('u1')).resolves.toBeNull();
    });

    it('returns chat id and enabled notifications of a linked user', async () => {
        const { lookup, links } = setup();
        await links.save(link('u1'));
        await expect(lookup.findByUserId('u1')).resolves.toEqual({
            chatId: CHAT_ID,
            notificationsEnabled: true,
        });
    });

    it('reports disabled notifications', async () => {
        const { lookup, links } = setup();
        const stored = link('u1');
        stored.disableNotifications(NOW);
        await links.save(stored);
        await expect(lookup.findByUserId('u1')).resolves.toEqual({
            chatId: CHAT_ID,
            notificationsEnabled: false,
        });
    });
});
