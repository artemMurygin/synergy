export interface TelegramRecipient {
    readonly chatId: bigint;
    readonly notificationsEnabled: boolean;
}

/** Finds the Telegram chat linked to a user; the only link-lookup port exposed to other modules. */
export abstract class TelegramRecipientLookupPort {
    /** `null` when the user has no Telegram link. */
    abstract findByUserId(userId: string): Promise<TelegramRecipient | null>;
}
