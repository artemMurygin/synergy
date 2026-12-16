export interface MistakePhrasingItem {
    readonly criterionId: string;
    readonly title: string;
    /** Сколько звонков сотрудника за день с этой ошибкой. */
    readonly count: number;
    /** Сколько звонков сотрудника за день всего. */
    readonly totalCalls: number;
    /** Пояснения VocalAI (обрезанные); без ФИО и email сотрудника. */
    readonly reasons: readonly string[];
}

export interface MistakePhrasingInput {
    readonly items: readonly MistakePhrasingItem[];
}

export interface PhrasedMistakes {
    readonly items: readonly { readonly criterionId: string; readonly text: string }[];
}

/** Ошибка «формулировки не настроены» (нет ключа или LLM выключен): use case переходит на названия критериев. */
export class MistakePhrasingNotConfiguredError extends Error {
    constructor(reason: string) {
        super(`Mistake phrasing is not configured: ${reason}`);
        this.name = 'MistakePhrasingNotConfiguredError';
    }
}

/** Короткие формулировки ошибок сотрудника по пояснениям VocalAI. Вход анонимный. */
export abstract class MistakePhrasingPort {
    abstract phrase(input: MistakePhrasingInput): Promise<PhrasedMistakes>;
}
