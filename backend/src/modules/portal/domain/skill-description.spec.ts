import { describe, expect, it } from 'vitest';
import {
    InvalidSkillDescriptionError,
    MAX_SKILL_DESCRIPTION_LENGTH,
    SkillDescription,
} from './skill-description';

describe('SkillDescription', () => {
    it('принимает пустое описание и описание на пределе длины', () => {
        expect(SkillDescription.of('').value).toBe('');
        const atLimit = 'а'.repeat(MAX_SKILL_DESCRIPTION_LENGTH);
        expect(SkillDescription.of(atLimit).value).toBe(atLimit);
    });

    it('длиннее предела -> InvalidSkillDescriptionError', () => {
        expect(() => SkillDescription.of('а'.repeat(MAX_SKILL_DESCRIPTION_LENGTH + 1))).toThrow(
            InvalidSkillDescriptionError,
        );
    });
});
