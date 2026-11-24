import { EssayCheckInvalidInputError } from './errors';

const MAX_TOPIC_LENGTH = 500;

/** Essay topic: trimmed, 1..500 characters. */
export class EssayTopic {
    private constructor(readonly value: string) {}

    static create(raw: string): EssayTopic {
        const value = raw.trim();
        if (value.length < 1 || value.length > MAX_TOPIC_LENGTH) {
            throw new EssayCheckInvalidInputError(
                `Topic must be 1-${String(MAX_TOPIC_LENGTH)} characters`,
            );
        }
        return new EssayTopic(value);
    }
}
