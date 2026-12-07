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
    nodeBin: '/opt/node/bin/node',
    nodeModulesDir: '/opt/node/node_modules',
};
const PYTHON_PATH = '/opt/py/bin/python3.12';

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

const ok: CommandResult = { exitCode: 0, stdout: `${PYTHON_PATH}\n` };

describe('SandboxProbe.detect', () => {
    it('reports everything available when all commands succeed', async () => {
        const { runner, calls } = fakeRunner(() => ok);

        const caps = await new SandboxProbe(runner, PROBE_OPTIONS).detect();

        expect(caps).toEqual({
            strictAvailable: true,
            officeAvailable: true,
            pythonAvailable: true,
            nodeAvailable: true,
            softLimiter: 'prlimit',
            procMountAvailable: true,
            pythonPath: PYTHON_PATH,
        });
        const bwrap = calls.find((c) => c.command === 'bwrap');
        expect(bwrap?.args).toEqual(expect.arrayContaining(['--ro-bind', '/usr', '/usr']));
        expect(bwrap?.args.at(-1)).toBe('true');
        expect(bwrap?.args).not.toContain('/usr/bin/true');
        expect(calls).toContainEqual(
            expect.objectContaining({
                command: '/opt/py/bin/python3',
                args: ['-c', 'import openpyxl, pandas, docx, sys; print(sys.executable)'],
            }),
        );
        const node = calls.find((c) => c.command === '/opt/node/bin/node');
        expect(node?.args).toEqual(['-e', "require('docx'); require('exceljs')"]);
        expect(node?.env).toEqual({ NODE_PATH: '/opt/node/node_modules' });
    });

    it('procfs в bwrap не монтируется (Docker): strict есть, procMountAvailable false', async () => {
        const { runner } = fakeRunner((c) =>
            c.command === 'bwrap' && c.args.includes('--proc') ? { exitCode: 1 } : ok,
        );

        const caps = await new SandboxProbe(runner, PROBE_OPTIONS).detect();

        expect(caps.strictAvailable).toBe(true);
        expect(caps.procMountAvailable).toBe(false);
    });

    it('без prlimit: soft через ulimit, strict недоступен', async () => {
        const { runner } = fakeRunner((c) => (c.command === 'prlimit' ? 'throw' : ok));

        const caps = await new SandboxProbe(runner, PROBE_OPTIONS).detect();

        expect(caps.softLimiter).toBe('ulimit');
        expect(caps.strictAvailable).toBe(false);
    });

    it('ни prlimit, ни ulimit: softLimiter null', async () => {
        const { runner } = fakeRunner((c) =>
            c.command === 'prlimit' || c.command === '/bin/sh' ? { exitCode: 1 } : ok,
        );

        expect((await new SandboxProbe(runner, PROBE_OPTIONS).detect()).softLimiter).toBeNull();
    });

    it('python без абсолютного пути в выводе считается недоступным', async () => {
        const { runner } = fakeRunner((c) =>
            c.command === '/opt/py/bin/python3' ? { exitCode: 0, stdout: '' } : ok,
        );

        const caps = await new SandboxProbe(runner, PROBE_OPTIONS).detect();

        expect(caps.pythonAvailable).toBe(false);
        expect(caps.pythonPath).toBeNull();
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
            softLimiter: null,
            procMountAvailable: false,
            pythonPath: null,
        });
    });

    it('officeAvailable requires both soffice and pdftoppm', async () => {
        const { runner } = fakeRunner((c) => (c.command === 'pdftoppm' ? { exitCode: 127 } : ok));

        expect((await new SandboxProbe(runner, PROBE_OPTIONS).detect()).officeAvailable).toBe(
            false,
        );
    });

    it('pythonAvailable and nodeAvailable are independent', async () => {
        const { runner } = fakeRunner((c) =>
            c.command === '/opt/node/bin/node' ? { exitCode: 1 } : ok,
        );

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
