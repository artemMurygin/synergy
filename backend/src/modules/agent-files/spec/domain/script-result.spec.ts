import { describe, expect, it } from 'vitest';
import { ScriptResult } from '../../domain/script-result';

const changes = {
    created: ['a.xlsx'],
    modified: ['b.docx'],
    deleted: [],
    rejected: [{ name: 'sub', kind: 'dir' as const }],
};
const base = {
    exitCode: 0,
    output: 'ok',
    timedOut: false,
    durationMs: 120,
    changes,
    outputMaxChars: 100,
};

describe('ScriptResult', () => {
    it('toText содержит код выхода, время, изменения и вывод', () => {
        const text = ScriptResult.of(base).toText();
        expect(text).toContain('exitCode: 0');
        expect(text).toContain('durationMs: 120');
        expect(text).toContain('created: a.xlsx');
        expect(text).toContain('modified: b.docx');
        expect(text).toContain('deleted: -');
        expect(text).toContain('rejected: sub (dir)');
        expect(text).toContain('ok');
        expect(text).not.toContain('rolledBack');
    });

    it('режет длинный вывод до головы и хвоста и ставит truncated', () => {
        const result = ScriptResult.of({
            ...base,
            output: `${'a'.repeat(50)}${'m'.repeat(100)}${'z'.repeat(50)}`,
            outputMaxChars: 100,
        });
        expect(result.truncated).toBe(true);
        expect(result.output.startsWith('a'.repeat(50))).toBe(true);
        expect(result.output.endsWith('z'.repeat(50))).toBe(true);
        expect(result.output).toContain('пропущено 100 символов');
    });

    it('сохраняет truncated от раннера для короткого вывода', () => {
        expect(ScriptResult.of({ ...base, truncated: true }).truncated).toBe(true);
        expect(ScriptResult.of(base).truncated).toBe(false);
    });

    it('показывает таймаут и откат', () => {
        const text = ScriptResult.of({
            ...base,
            exitCode: null,
            timedOut: true,
            rolledBack: true,
        }).toText();
        expect(text).toContain('timedOut: да');
        expect(text).toContain('rolledBack: да');
    });
});
