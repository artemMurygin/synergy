import { ArgumentInvalidError } from '../../../shared/errors';

export const MAX_DETAIL_TEXT_LENGTH = 2000;

export class InvalidDetailTextError extends ArgumentInvalidError {}

/** Короткое уточнение анкеты: trimmed, 1-2000 characters. */
export class DetailText {
    private constructor(readonly value: string) {}

    static of(raw: string): DetailText {
        const value = raw.trim();
        if (value.length === 0) throw new InvalidDetailTextError('DetailText must not be empty');
        if (value.length > MAX_DETAIL_TEXT_LENGTH) {
            throw new InvalidDetailTextError(
                `DetailText is longer than ${String(MAX_DETAIL_TEXT_LENGTH)} characters`,
            );
        }
        return new DetailText(value);
    }

    equals(other: DetailText): boolean {
        return this.value === other.value;
    }
}
