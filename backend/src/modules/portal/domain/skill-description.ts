import { ArgumentInvalidError } from '../../../shared/errors';

export const MAX_SKILL_DESCRIPTION_LENGTH = 10000;

export class InvalidSkillDescriptionError extends ArgumentInvalidError {}

/** Skill description: may be empty, at most 10 000 characters. */
export class SkillDescription {
    private constructor(readonly value: string) {}

    static of(raw: string): SkillDescription {
        if (raw.length > MAX_SKILL_DESCRIPTION_LENGTH) {
            throw new InvalidSkillDescriptionError(
                `Skill description is longer than ${String(MAX_SKILL_DESCRIPTION_LENGTH)} characters`,
            );
        }
        return new SkillDescription(raw);
    }
}
