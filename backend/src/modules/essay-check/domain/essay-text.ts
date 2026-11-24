import { EssayCheckInvalidInputError, EssayTextTooLongError } from './errors';

export const MAX_ESSAY_WORDS = 2000;
export const MAX_ESSAY_CHARS = 30_000;

// Initials followed by a capitalised surname count as one word: «М.Ю. Лермонтов», «М. Ю. Лермонтов».
const INITIALS_WITH_SURNAME = /(?:\p{Lu}\.[^\S\n]?){1,2}\p{Lu}\p{L}*(?:[-'’]\p{L}+)*/gu;
// A word is a run of letters, possibly joined by inner hyphens or apostrophes.
const WORD = /\p{L}+(?:[-‐‑'’]\p{L}+)*/gu;

/** Counts words by the rules of the final essay: digits and symbols are not words. */
export function countWords(text: string): number {
    const withoutInitials = text.replace(INITIALS_WITH_SURNAME, ' W ');
    return withoutInitials.match(WORD)?.length ?? 0;
}

function normalize(raw: string): string {
    return raw
        .normalize('NFC')
        .replace(/\r\n?/g, '\n')
        .replace(/[\u00AD\u200B-\u200D\u2060\uFEFF]/g, '')
        .replace(/[^\S\n]+/g, ' ')
        .replace(/ ?\n ?/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

/** Normalised essay text with its word count; enforces technical bounds (not grading rules). */
export class EssayText {
    private constructor(
        readonly value: string,
        readonly wordCount: number,
    ) {}

    static create(raw: string): EssayText {
        const value = normalize(raw);
        const wordCount = countWords(value);
        if (wordCount === 0) {
            throw new EssayCheckInvalidInputError('Essay text has no words');
        }
        if (wordCount > MAX_ESSAY_WORDS || value.length > MAX_ESSAY_CHARS) {
            throw new EssayTextTooLongError();
        }
        return new EssayText(value, wordCount);
    }

    /** Restores a stored value without re-validating bounds. */
    static restore(value: string): EssayText {
        return new EssayText(value, countWords(value));
    }
}
