import { GoogleFileKind } from './google-file-kind';

export type AppProperties = Readonly<Record<string, string>>;

const THREAD = 'synergyThreadId';
const USER = 'synergyUserId';
const KIND = 'synergyKind';

/** Привязка Google-файла к чату; хранится в Drive `appProperties`. */
export class ChatBinding {
    private constructor(
        readonly threadId: string,
        readonly userId: string,
        readonly kind: GoogleFileKind,
    ) {}

    static of(input: { threadId: string; userId: string; kind: GoogleFileKind }): ChatBinding {
        return new ChatBinding(input.threadId, input.userId, input.kind);
    }

    toAppProperties(): Record<string, string> {
        return { [THREAD]: this.threadId, [USER]: this.userId, [KIND]: this.kind };
    }

    /** Неполные или некорректные свойства дают `null`. */
    static fromAppProperties(props: AppProperties | null | undefined): ChatBinding | null {
        if (!props) return null;
        const threadId = props[THREAD];
        const userId = props[USER];
        const kind = props[KIND];
        if (!threadId || !userId || !GoogleFileKind.is(kind)) return null;
        return new ChatBinding(threadId, userId, kind);
    }
}
