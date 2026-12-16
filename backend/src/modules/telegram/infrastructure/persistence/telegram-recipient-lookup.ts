import { Injectable } from '@nestjs/common';
import {
    TelegramRecipientLookupPort,
    type TelegramRecipient,
} from '../../contracts/telegram-recipient-lookup';
import { TelegramLinkRepositoryPort } from '../../domain/ports/telegram-link-repository.port';

/** Lookup of the linked Telegram chat through the `telegram_links` repository. */
@Injectable()
export class TelegramRecipientLookup extends TelegramRecipientLookupPort {
    constructor(private readonly links: TelegramLinkRepositoryPort) {
        super();
    }

    async findByUserId(userId: string): Promise<TelegramRecipient | null> {
        const link = await this.links.findByUserId(userId);
        if (link === null) return null;
        return { chatId: link.chatId, notificationsEnabled: link.notificationsEnabled };
    }
}
