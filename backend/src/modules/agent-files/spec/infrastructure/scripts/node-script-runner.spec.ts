import { delimiter } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    NodeScriptRunner,
    supportsNetPermissionFlag,
    type RunProcessFn,
} from '../../../infrastructure/scripts/node-script-runner';

interface Call {
    command: string;
    args: readonly string[];
    options: Parameters<RunProcessFn>[2];
}

function setup(
    overrides: { timedOut?: boolean; discardedChars?: number; nodeVersion?: string } = {},
): {
    runner: NodeScriptRunner;
    calls: Call[];
} {
    const calls: Call[] = [];
    const run: RunProcessFn = (command, args, options) => {
        calls.push({ command, args, options });
        return Promise.resolve({
            exitCode: overrides.timedOut === true ? null : 0,
            output: 'готово',
            discardedChars: overrides.discardedChars ?? 0,
            timedOut: overrides.timedOut ?? false,
            durationMs: 12,
        });
    };
    const runner = new NodeScriptRunner({
        memoryMb: 512,
        outputMaxChars: 777,
        run,
        brandRoot: '/app/brand',
        librariesDir: '/app/node_modules',
        nodeVersion: overrides.nodeVersion ?? '26.0.0',
    });
    return { runner, calls };
}

describe('NodeScriptRunner', () => {
    it('запускает node с моделью разрешений, чтением папки и библиотек, записью только в папку', async () => {
        const { runner, calls } = setup();

        await runner.run({
            workspaceDir: '/w/run',
            scriptPath: '/w/run/.exec/s.cjs',
            timeoutSec: 30,
        });

        const call = calls[0];
        expect(call.command).toBe(process.execPath);
        const args = call.args;
        expect(args).toContain('--permission');
        const reads = args.filter((a) => a.startsWith('--allow-fs-read='));
        expect(reads).toEqual([
            '--allow-fs-read=/w/run',
            '--allow-fs-read=/app/node_modules',
            '--allow-fs-read=/app/brand',
        ]);
        expect(args.filter((a) => a.startsWith('--allow-fs-write='))).toEqual([
            '--allow-fs-write=/w/run',
        ]);
        expect(args).toContain('--allow-fs-write=/w/run');
        expect(args).toContain('--max-old-space-size=512');
        expect(args.at(-1)).toBe('/w/run/.exec/s.cjs');
        expect(args).toContain('--allow-net');
        for (const forbidden of ['--allow-child-process', '--allow-worker', '--allow-addons']) {
            expect(args.some((a) => a.startsWith(forbidden))).toBe(false);
        }
    });

    it('на Node без флага --allow-net не передаёт его: сеть там не ограничивается', async () => {
        const { runner, calls } = setup({ nodeVersion: '24.24.0' });

        await runner.run({ workspaceDir: '/w/run', scriptPath: '/w/run/s.cjs', timeoutSec: 30 });

        expect(calls[0].args.some((a) => a.startsWith('--allow-net'))).toBe(false);
        expect(calls[0].args).toContain('--permission');
    });

    it('cwd — рабочая папка, окружение — только NODE_PATH, таймаут в миллисекундах', async () => {
        const { runner, calls } = setup();

        await runner.run({ workspaceDir: '/w/run', scriptPath: '/w/run/s.cjs', timeoutSec: 30 });

        const options = calls[0].options;
        expect(options.cwd).toBe('/w/run');
        expect(options.env).toEqual({
            NODE_PATH: ['/app/node_modules', '/app/brand/lib'].join(delimiter),
        });
        expect(options.timeoutMs).toBe(30_000);
        expect(options.outputMaxChars).toBe(777);
    });

    it('переводит результат процесса в ScriptRunOutput', async () => {
        const { runner } = setup({ timedOut: true, discardedChars: 5 });

        const result = await runner.run({
            workspaceDir: '/w',
            scriptPath: '/w/s.cjs',
            timeoutSec: 1,
        });

        expect(result).toEqual({
            exitCode: null,
            output: 'готово',
            truncated: true,
            timedOut: true,
            durationMs: 12,
        });
    });
});

describe('supportsNetPermissionFlag', () => {
    it.each([
        ['24.24.0', false],
        ['22.1.0', false],
        ['25.0.0', true],
        ['26.2.1', true],
    ])('Node %s: %s', (version, expected) => {
        expect(supportsNetPermissionFlag(version)).toBe(expected);
    });
});
