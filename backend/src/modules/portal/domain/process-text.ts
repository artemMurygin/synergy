import { ArgumentInvalidError } from '../../../shared/errors';

export const MAX_PROCESS_TEXT_LENGTH = 10000;

export class InvalidProcessTextError extends ArgumentInvalidError {}

/** Описание процесса или желаемого результата: trimmed, 1-10000 characters. */
export class ProcessText {
    private constructor(readonly value: string) {}

    static of(raw: string): ProcessText {
        const value = raw.trim();
        if (value.length === 0) throw new InvalidProcessTextError('ProcessText must not be empty');
        if (value.length > MAX_PROCESS_TEXT_LENGTH) {
            throw new InvalidProcessTextError(
                `ProcessText is longer than ${String(MAX_PROCESS_TEXT_LENGTH)} characters`,
            );
        }
        return new ProcessText(value);
    }

    equals(other: ProcessText): boolean {
        return this.value === other.value;
    }
}
