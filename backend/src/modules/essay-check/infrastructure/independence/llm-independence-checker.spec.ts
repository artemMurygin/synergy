import { describe, expect, it } from 'vitest';
import type { RawGrading } from '../../domain/raw-grading';
import { LlmIndependenceChecker } from './llm-independence-checker';

const base: RawGrading = {
    independence: { passed: true, comment: 'Своими словами' },
    k1: { passed: true, comment: 'a' },
    k2: { passed: true, comment: 'a' },
    k3: { passed: true, comment: 'a' },
    k4: { passed: true, comment: 'a' },
    k5Errors: [],
    summary: 's',
    recommendations: ['r'],
};

describe('LlmIndependenceChecker', () => {
    it('returns the verdict from grading.independence', async () => {
        const checker = new LlmIndependenceChecker();
        await expect(checker.check({ text: 't', grading: base })).resolves.toEqual({
            passed: true,
            comment: 'Своими словами',
        });
        await expect(
            checker.check({
                text: 't',
                grading: { ...base, independence: { passed: false, comment: 'Скопировано' } },
            }),
        ).resolves.toEqual({ passed: false, comment: 'Скопировано' });
    });
});
