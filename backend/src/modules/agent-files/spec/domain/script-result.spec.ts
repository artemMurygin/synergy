import { describe, expect, it } from 'vitest';
import { ScriptResult } from '../../domain/script-result';

const changes = { created: ['a.xlsx'], modified: [], removed: [], rejected: [] };
const base = { exitCode: 0, timedOut: false, durationMs: 10, changes };

describe('ScriptResult.of', () => {
    it('keeps short output intact', () => {
        const result = ScriptResult.of({ ...base, output: 'hello', outputMaxChars: 100 });

        expect(result.output).toBe('hello');
        expect(result.truncatedChars).toBe(0);
        expect(result.changes.created).toEqual(['a.xlsx']);
    });

    it('keeps head and tail halves and reports skipped characters', () => {
        const output = `${'A'.repeat(50)}${'M'.repeat(100)}${'Z'.repeat(50)}`;

        const result = ScriptResult.of({ ...base, output, outputMaxChars: 100 });

        expect(result.truncatedChars).toBe(100);
        expect(result.output.startsWith('A'.repeat(50))).toBe(true);
        expect(result.output.endsWith('Z'.repeat(50))).toBe(true);
        expect(result.output).toContain('пропущено 100 символов');
        expect(result.output).not.toContain('M');
    });

    it('does not truncate output of exactly the limit', () => {
        const result = ScriptResult.of({ ...base, output: 'x'.repeat(100), outputMaxChars: 100 });

        expect(result.truncatedChars).toBe(0);
    });

    it('adds characters already dropped by the runner', () => {
        const result = ScriptResult.of({
            ...base,
            output: 'x',
            truncatedChars: 7,
            outputMaxChars: 100,
        });

        expect(result.truncatedChars).toBe(7);
    });
});
