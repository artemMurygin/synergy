import { describe, expect, it } from 'vitest';
import {
    SandboxProbe,
    type CommandRunner,
    type CommandResult,
} from '../../infrastructure/sandbox-probe';

interface Call {
    command: string;
    args: readonly string[];
    env?: Record<string, string>;
}

const PROBE_OPTIONS = {
    pythonBin: '/opt/py/bin/python3',
    nodeModulesDir: '/opt/node/node_modules',
};

function fakeRunner(respond: (call: Call) => CommandResult | 'throw'): {
    runner: CommandRunner;
    calls: Call[];
} {
    const calls: Call[] = [];
    const runner: CommandRunner = (command, args, options) => {
        const call: Call = { command, args, env: options?.env };
        calls.push(call);
        const result = respond(call);
        if (result === 'throw') return Promise.reject(new Error('spawn ENOENT'));
        return Promise.resolve(result);
    };
    return { runner, calls };
}

const ok: CommandResult = { exitCode: 0 };

describe('SandboxProbe.detect', () => {
    it('reports everything available when all commands succeed', async () => {
        const { runner, calls } = fakeRunner(() => ok);

        const caps = await new SandboxProbe(runner, PROBE_OPTIONS).detect();

        expect(caps).toEqual({
            strictAvailable: true,
            officeAvailable: true,
            pythonAvailable: true,
            nodeAvailable: true,
        });
        expect(calls).toContainEqual(
            expect.objectContaining({
                command: 'bwrap',
                args: expect.arrayContaining([
                    '--ro-bind',
                    '/usr',
                    '/usr',
                    '/usr/bin/true',
                ]) as string[],
            }),
        );
        expect(calls.map((c) => c.command)).toEqual(
            expect.arrayContaining(['soffice', 'pdftoppm', '/opt/py/bin/python3', 'node']),
        );
        expect(calls).toContainEqual(
            expect.objectContaining({
                command: '/opt/py/bin/python3',
                args: ['-c', 'import openpyxl, pandas, docx'],
            }),
        );
        const node = calls.find((c) => c.command === 'node');
        expect(node?.args).toEqual(['-e', "require('docx'); require('exceljs')"]);
        expect(node?.env?.NODE_PATH).toBe('/opt/node/node_modules');
    });

    it('checks soffice --version and pdftoppm -v', async () => {
        const { runner, calls } = fakeRunner(() => ok);

        await new SandboxProbe(runner, PROBE_OPTIONS).detect();

        expect(calls).toContainEqual(
            expect.objectContaining({ command: 'soffice', args: ['--version'] }),
        );
        expect(calls).toContainEqual(
            expect.objectContaining({ command: 'pdftoppm', args: ['-v'] }),
        );
    });

    it('strictAvailable is false when bwrap exits non-zero', async () => {
        const { runner } = fakeRunner((c) => (c.command === 'bwrap' ? { exitCode: 1 } : ok));

        const caps = await new SandboxProbe(runner, PROBE_OPTIONS).detect();

        expect(caps.strictAvailable).toBe(false);
        expect(caps.officeAvailable).toBe(true);
    });

    it('launch errors give false instead of an exception', async () => {
        const { runner } = fakeRunner(() => 'throw');

        const caps = await new SandboxProbe(runner, PROBE_OPTIONS).detect();

        expect(caps).toEqual({
            strictAvailable: false,
            officeAvailable: false,
            pythonAvailable: false,
            nodeAvailable: false,
        });
    });

    it('officeAvailable requires both soffice and pdftoppm', async () => {
        const { runner } = fakeRunner((c) => (c.command === 'pdftoppm' ? { exitCode: 127 } : ok));

        expect((await new SandboxProbe(runner, PROBE_OPTIONS).detect()).officeAvailable).toBe(
            false,
        );
    });

    it('pythonAvailable and nodeAvailable are independent', async () => {
        const { runner } = fakeRunner((c) => (c.command === 'node' ? { exitCode: 1 } : ok));

        const caps = await new SandboxProbe(runner, PROBE_OPTIONS).detect();

        expect(caps.pythonAvailable).toBe(true);
        expect(caps.nodeAvailable).toBe(false);
    });

    it('treats a null exit code (killed/timeout) as unavailable', async () => {
        const { runner } = fakeRunner((c) => (c.command === 'soffice' ? { exitCode: null } : ok));

        expect((await new SandboxProbe(runner, PROBE_OPTIONS).detect()).officeAvailable).toBe(
            false,
        );
    });
});
