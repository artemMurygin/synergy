import { ArgumentInvalidError } from '../../../shared/errors';

export const MAX_SKILL_DESCRIPTION_LENGTH = 10000;

export class InvalidSkillDescriptionError extends ArgumentInvalidError {}

/** Описание навыка: не длиннее 10 000 символов (те же правила, что в HTTP и в чате). */
export function checkSkillDescription(text: string): string {
    if (text.length > MAX_SKILL_DESCRIPTION_LENGTH) {
        throw new InvalidSkillDescriptionError(
            `Skill description is longer than ${String(MAX_SKILL_DESCRIPTION_LENGTH)} characters`,
        );
    }
    return text;
}
