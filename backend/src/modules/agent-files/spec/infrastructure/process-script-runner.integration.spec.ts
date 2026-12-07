import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { IsolationMode } from '../../domain/isolation-mode';
import type { ScriptRunOutput } from '../../domain/ports/script-runner.port';
import { SandboxLimits } from '../../domain/sandbox-limits';
import { ScriptRequest, type ScriptLanguage } from '../../domain/script-request';
import { ProcessScriptRunner } from '../../infrastructure/process-script-runner';

const which = (bin: string): string | null => {
    const result = spawnSync('which', [bin], { encoding: 'utf8' });
    const path = result.stdout.trim();
    return result.status === 0 && path !== '' ? path : null;
};
const python = which('python3');
const prlimit = which('prlimit');
const bwrap = which('bwrap');
const canRunSoft = python !== null;
const canRunStrict = canRunSoft && prlimit !== null && bwrap !== null && bwrapWorks();

function bwrapWorks(): boolean {
    return spawnSync('bwrap', ['--unshare-all', 'true']).status === 0;
}

const WORKSPACE_MAX_BYTES = 10 * 1024 * 1024;

function limits(overrides: { memoryMb?: number; outputMaxChars?: number } = {}): SandboxLimits {
    return SandboxLimits.of(
        {
            timeoutSec: 20,
            memoryMb: overrides.memoryMb ?? 4096,
            cpuSec: 60,
            maxFileBytes: WORKSPACE_MAX_BYTES,
            outputMaxChars: overrides.outputMaxChars ?? 20_000,
        },
        WORKSPACE_MAX_BYTES,
    );
}

function request(language: ScriptLanguage, code: string, timeoutSec = 20): ScriptRequest {
    return ScriptRequest.of(
        { language, code, timeoutSec },
        { defaultTimeoutSec: 20, maxTimeoutSec: 180 },
    );
}

function suite(mode: IsolationMode): void {
    let base: string;
    let root: string;
    let id: string;
    let workDir: string;
    let execDir: string;
    let runner: ProcessScriptRunner;

    beforeEach(async () => {
        base = await mkdtemp(join(tmpdir(), 'script-runner-'));
        root = join(base, 'root');
        id = '11111111-2222-4333-8444-555555555555';
        workDir = join(root, id);
        execDir = `${workDir}.exec`;
        await mkdir(workDir, { recursive: true });
        await mkdir(execDir);
        runner = new ProcessScriptRunner({
            root,
            pythonBin: python ?? 'python3',
            nodeBin: which('node') ?? process.execPath,
            nodeModulesDir: join(base, 'node_modules'),
            softLimiter: prlimit === null ? 'ulimit' : 'prlimit',
        });
        await mkdir(join(base, 'node_modules'));
    });

    afterEach(async () => {
        await rm(base, { recursive: true, force: true });
    });

    const run = (req: ScriptRequest, lim = limits()): Promise<ScriptRunOutput> =>
        runner.run({ workspaceId: id, execDir, request: req, limits: lim, mode });

    it('создаёт рабочую папку с маркером, если её ещё нет, и восстанавливает удалённый маркер', async () => {
        await rm(workDir, { recursive: true, force: true });

        const result = await run(
            request(
                'python',
                "import os\nopen('a.txt', 'w').write('1')\nos.remove('.agent-workspace')",
            ),
        );

        expect(result.exitCode).toBe(0);
        expect(await readFile(join(workDir, 'a.txt'), 'utf8')).toBe('1');
        expect(await readFile(join(workDir, '.agent-workspace'), 'utf8')).toBe('');
    });

    it('маркер, подменённый каталогом с данными, заменяется файлом', async () => {
        const result = await run(
            request(
                'python',
                "import os\nos.remove('.agent-workspace')\nos.mkdir('.agent-workspace')\n" +
                    "open('.agent-workspace/big.bin', 'w').write('x' * 1000)",
            ),
        );

        expect(result.exitCode).toBe(0);
        expect(await readFile(join(workDir, '.agent-workspace'), 'utf8')).toBe('');
    });

    it('python: скрипт создаёт файл в рабочей папке и печатает вывод', async () => {
        const result = await run(
            request('python', "open('out.txt', 'w').write('hi')\nprint('done')"),
        );

        expect(result).toMatchObject({ exitCode: 0, timedOut: false, truncatedChars: 0 });
        expect(result.stdoutStderr).toContain('done');
        expect(await readFile(join(workDir, 'out.txt'), 'utf8')).toBe('hi');
    });

    it('node: скрипт создаёт файл в рабочей папке', async () => {
        const result = await run(
            request('node', "require('fs').writeFileSync('out.txt', 'hi'); console.log('done')"),
        );

        expect(result.exitCode).toBe(0);
        expect(result.stdoutStderr).toContain('done');
        expect(await readFile(join(workDir, 'out.txt'), 'utf8')).toBe('hi');
    });

    it('исключение даёт traceback и ненулевой код как результат', async () => {
        const result = await run(request('python', "raise ValueError('boom')"));

        expect(result.exitCode).not.toBe(0);
        expect(result.exitCode).not.toBeNull();
        expect(result.timedOut).toBe(false);
        expect(result.stdoutStderr).toContain('Traceback');
        expect(result.stdoutStderr).toContain('ValueError: boom');
    });

    it('скрипт из файла рабочей папки запускается', async () => {
        await writeFile(join(workDir, 'task.py'), "print('from file')");

        const result = await run(
            ScriptRequest.of(
                { language: 'python', file: 'task.py' },
                { defaultTimeoutSec: 20, maxTimeoutSec: 180 },
            ),
        );

        expect(result.exitCode).toBe(0);
        expect(result.stdoutStderr).toContain('from file');
    });

    it('в выводе окружения нет секрета backend', async () => {
        process.env.AGENT_RUNNER_SECRET = 'top-secret-value';
        try {
            const py = await run(request('python', 'import os\nprint(dict(os.environ))'));
            const js = await run(request('node', 'console.log(JSON.stringify(process.env))'));

            expect(py.stdoutStderr).not.toContain('top-secret-value');
            expect(py.stdoutStderr).not.toContain('AGENT_RUNNER_SECRET');
            expect(js.stdoutStderr).not.toContain('top-secret-value');
        } finally {
            delete process.env.AGENT_RUNNER_SECRET;
        }
    });

    it('большой вывод ограничивается буфером, лишнее считается', async () => {
        const result = await run(
            request('python', "print('x' * 100000)"),
            limits({ outputMaxChars: 1000 }),
        );

        expect(result.exitCode).toBe(0);
        expect(result.stdoutStderr.length).toBeLessThanOrEqual(2000);
        expect(result.truncatedChars).toBeGreaterThan(98_000);
    });

    it('бесконечный цикл с дочерним процессом убит по таймауту вместе с потомком', async () => {
        const pidFile = join(workDir, 'child.pid');
        const code = [
            'import subprocess, time',
            "child = subprocess.Popen(['sleep', '300'])",
            `open(${JSON.stringify(pidFile)}, 'w').write(str(child.pid))`,
            'while True:',
            '    time.sleep(0.1)',
        ].join('\n');
        // в strict рабочая папка лежит в /work
        const pidPath = mode === 'strict' ? '/work/child.pid' : pidFile;
        const started = Date.now();

        const result = await run(
            request('python', code.replace(JSON.stringify(pidFile), JSON.stringify(pidPath)), 1),
        );

        expect(result.timedOut).toBe(true);
        expect(Date.now() - started).toBeLessThan(10_000);
        const childPid = Number(await readFile(pidFile, 'utf8'));
        await new Promise((resolve) => setTimeout(resolve, 200));
        expect(() => process.kill(childPid, 0)).toThrow();
    });
}

describe.skipIf(!canRunSoft)('ProcessScriptRunner (soft)', () => {
    suite('soft');
});

describe.skipIf(!canRunStrict)('ProcessScriptRunner (strict)', () => {
    suite('strict');

    it('strict: файлы backend вне рабочей папки скрипту не видны', async () => {
        const base = await mkdtemp(join(tmpdir(), 'script-runner-strict-'));
        const root = join(base, 'root');
        const id = '11111111-2222-4333-8444-555555555555';
        const workDir = join(root, id);
        const execDir = `${workDir}.exec`;
        await mkdir(workDir, { recursive: true });
        await mkdir(execDir);
        await writeFile(join(base, 'secret.txt'), 'secret');
        const runner = new ProcessScriptRunner({
            root,
            pythonBin: python ?? 'python3',
            nodeBin: process.execPath,
            nodeModulesDir: join(base, 'node_modules'),
        });
        try {
            const result = await runner.run({
                workspaceId: id,
                execDir,
                request: request(
                    'python',
                    `import os\nprint(os.path.exists(${JSON.stringify(join(base, 'secret.txt'))}))`,
                ),
                limits: limits(),
                mode: 'strict',
            });

            expect(result.stdoutStderr).toContain('False');
            expect(existsSync(join(base, 'secret.txt'))).toBe(true);
        } finally {
            await rm(base, { recursive: true, force: true });
        }
    });
});
