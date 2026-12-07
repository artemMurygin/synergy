import { describe, expect, it } from 'vitest';
import { WorkspaceError } from '../../domain/errors';
import { IsolationMode } from '../../domain/isolation-mode';
import { SandboxLimits } from '../../domain/sandbox-limits';
import { ScriptRequest } from '../../domain/script-request';

const options = { defaultTimeoutSec: 60, maxTimeoutSec: 180 };

describe('ScriptRequest.of', () => {
    it('accepts code with default timeout', () => {
        const request = ScriptRequest.of({ language: 'python', code: 'print(1)' }, options);

        expect(request.language).toBe('python');
        expect(request.code).toBe('print(1)');
        expect(request.file).toBeNull();
        expect(request.timeoutSec).toBe(60);
    });

    it('accepts a file name', () => {
        const request = ScriptRequest.of(
            { language: 'node', file: 'build.js', timeoutSec: 5 },
            options,
        );

        expect(request.file?.value).toBe('build.js');
        expect(request.code).toBeNull();
        expect(request.timeoutSec).toBe(5);
    });

    it.each([
        ['unknown language', { language: 'ruby', code: 'x' }],
        ['neither code nor file', { language: 'python' }],
        ['both code and file', { language: 'python', code: 'x', file: 'a.py' }],
        ['empty code', { language: 'python', code: '   ' }],
        ['too long code', { language: 'python', code: 'a'.repeat(100_001) }],
        ['zero timeout', { language: 'python', code: 'x', timeoutSec: 0 }],
        ['timeout over max', { language: 'python', code: 'x', timeoutSec: 181 }],
        ['fractional timeout', { language: 'python', code: 'x', timeoutSec: 1.5 }],
        ['path in file name', { language: 'python', file: '../a.py' }],
    ])('rejects %s', (_label, input) => {
        expect(() => ScriptRequest.of(input, options)).toThrow(WorkspaceError);
    });

    it('accepts code of exactly 100000 characters and timeout at the max', () => {
        expect(() =>
            ScriptRequest.of(
                { language: 'node', code: 'a'.repeat(100_000), timeoutSec: 180 },
                options,
            ),
        ).not.toThrow();
    });
});

describe('SandboxLimits.of', () => {
    const valid = {
        timeoutSec: 60,
        memoryMb: 768,
        cpuSec: 120,
        maxFileBytes: 1000,
        outputMaxChars: 20000,
    };

    it('accepts positive values within workspace limit', () => {
        expect(SandboxLimits.of(valid, 1000).maxFileBytes).toBe(1000);
    });

    it('rejects non-positive values', () => {
        expect(() => SandboxLimits.of({ ...valid, memoryMb: 0 }, 1000)).toThrow(WorkspaceError);
        expect(() => SandboxLimits.of({ ...valid, cpuSec: -1 }, 1000)).toThrow(WorkspaceError);
    });

    it('rejects maxFileBytes above the workspace limit', () => {
        expect(() => SandboxLimits.of(valid, 999)).toThrow(WorkspaceError);
    });
});

describe('IsolationMode.of', () => {
    it('accepts strict and soft only', () => {
        expect(IsolationMode.of('strict')).toBe('strict');
        expect(IsolationMode.of('soft')).toBe('soft');
        expect(() => IsolationMode.of('off')).toThrow(WorkspaceError);
    });
});
