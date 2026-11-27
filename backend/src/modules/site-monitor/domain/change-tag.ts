import { ArgumentInvalidError } from '../../../shared/errors';

export const CHANGE_TAGS = [
    'новый контент',
    'удалён контент',
    'изменён текст',
    'исправление ссылок',
    'техническое',
] as const;

export type ChangeTagValue = (typeof CHANGE_TAGS)[number];

export class InvalidChangeTagError extends ArgumentInvalidError {}

/** Метка карточки: ранг 0 содержательные, 1 ссылки, 2 техническое. */
export class ChangeTag {
    private constructor(readonly value: ChangeTagValue) {}

    static parse(raw: string): ChangeTag {
        const value = CHANGE_TAGS.find((candidate) => candidate === raw);
        if (value === undefined) {
            throw new InvalidChangeTagError(`Unknown change tag: ${raw}`);
        }
        return new ChangeTag(value);
    }

    get rank(): 0 | 1 | 2 {
        if (this.value === 'исправление ссылок') return 1;
        if (this.value === 'техническое') return 2;
        return 0;
    }

    get isSubstantive(): boolean {
        return this.rank === 0;
    }

    equals(other: ChangeTag): boolean {
        return this.value === other.value;
    }
}
