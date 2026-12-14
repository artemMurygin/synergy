import { InvalidRemoteSpecError } from '../errors';

export const MAX_FIND_LENGTH = 500;

export interface TextReplacement {
    find: string;
    replace: string;
    matchCase: boolean;
}

/** Точечная замена текста в документе: искомая строка 1..500 символов. */
export const TextReplacement = {
    of(input: { find: string; replace: string; matchCase?: boolean }): TextReplacement {
        if (input.find.length < 1 || input.find.length > MAX_FIND_LENGTH)
            throw new InvalidRemoteSpecError(
                `Искомый текст должен быть от 1 до ${String(MAX_FIND_LENGTH)} символов`,
            );
        return { find: input.find, replace: input.replace, matchCase: input.matchCase ?? false };
    },
};
