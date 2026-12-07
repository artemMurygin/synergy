import { afterEach, describe, expect, it } from 'vitest';
import { SandboxLimits } from '../../domain/sandbox-limits';
import {
    buildSandboxCommand,
    type SandboxCommandInput,
} from '../../infrastructure/sandbox-command';

const limits = SandboxLimits.of(
    { timeoutSec: 60, memoryMb: 768, cpuSec: 120, maxFileBytes: 1000, outputMaxChars: 20000 },
    10_000,
);

const input: SandboxCommandInput = {
    workDir: '/data/ws/abc',
    execDir: '/data/ws/abc.exec',
    interpreter: '/opt/agent-python/bin/python3',
    scriptPath: '/data/ws/abc.exec/script-1.py',
    limits,
    nodeModulesDir: '/opt/agent-node/node_modules',
};

const ALLOWED = ['PATH', 'HOME', 'TMPDIR', 'LANG', 'NODE_PATH', 'PYTHONDONTWRITEBYTECODE'];

describe('buildSandboxCommand', () => {
    afterEach(() => {
        delete process.env.AGENT_SECRET_FOR_TEST;
    });

    describe('strict', () => {
        const cmd = buildSandboxCommand('strict', input);

        it('запускает bwrap с изоляцией и очищенным окружением', () => {
            expect(cmd.command).toBe('bwrap');
            for (const flag of [
                '--unshare-all',
                '--die-with-parent',
                '--new-session',
                '--clearenv',
            ]) {
                expect(cmd.args).toContain(flag);
            }
        });

        it('монтирует системные каталоги на чтение и рабочую папку на запись в /work', () => {
            const joined = cmd.args.join(' ');
            expect(joined).toContain('--ro-bind /usr /usr');
            expect(joined).toContain('--ro-bind-try /lib /lib');
            expect(joined).toContain('--ro-bind-try /etc/fonts /etc/fonts');
            expect(joined).toContain('--ro-bind /opt/agent-python /opt/agent-python');
            expect(joined).toContain(
                '--ro-bind /opt/agent-node/node_modules /opt/agent-node/node_modules',
            );
            expect(joined).toContain('--bind /data/ws/abc /work');
            expect(joined).toContain('--tmpfs /tmp');
            expect(joined).toContain('--proc /proc');
            expect(joined).toContain('--dev /dev');
            expect(joined).toContain('--chdir /work');
        });

        it('не показывает скрипту каталог backend и запускает prlimit и nice внутри', () => {
            const joined = cmd.args.join(' ');
            expect(joined).not.toContain('/app');
            const prlimit = cmd.args.indexOf('prlimit');
            expect(prlimit).toBeGreaterThan(cmd.args.indexOf('--chdir'));
            expect(cmd.args.slice(prlimit)).toEqual([
                'prlimit',
                `--as=${String(768 * 1024 * 1024)}`,
                '--cpu=120',
                '--nofile=256',
                '--fsize=1000',
                'nice',
                '-n',
                '10',
                '/opt/agent-python/bin/python3',
                '/exec/script-1.py',
            ]);
        });

        it('окружение только из белого списка', () => {
            expect(Object.keys(cmd.env).every((key) => ALLOWED.includes(key))).toBe(true);
            expect(cmd.env.HOME).toBe('/tmp');
        });
    });

    describe('soft', () => {
        const cmd = buildSandboxCommand('soft', input);

        it('запускает prlimit с nice без bwrap', () => {
            expect(cmd.command).toBe('prlimit');
            expect(cmd.args).toEqual([
                `--as=${String(768 * 1024 * 1024)}`,
                '--cpu=120',
                '--nofile=256',
                '--fsize=1000',
                'nice',
                '-n',
                '10',
                '/opt/agent-python/bin/python3',
                '/data/ws/abc.exec/script-1.py',
            ]);
        });

        it('HOME и TMPDIR указывают в execDir, окружение из белого списка', () => {
            expect(cmd.env.HOME).toBe('/data/ws/abc.exec');
            expect(cmd.env.TMPDIR).toBe('/data/ws/abc.exec');
            expect(cmd.env.NODE_PATH).toBe('/opt/agent-node/node_modules');
            expect(Object.keys(cmd.env).every((key) => ALLOWED.includes(key))).toBe(true);
        });
    });

    describe('soft через ulimit (нет prlimit, macOS)', () => {
        const cmd = buildSandboxCommand('soft', { ...input, softLimiter: 'ulimit' });

        it('запускает /bin/sh, лимиты и интерпретатор передаются позиционными аргументами', () => {
            expect(cmd.command).toBe('/bin/sh');
            expect(cmd.args[0]).toBe('-c');
            expect(cmd.args.slice(2)).toEqual([
                'sandbox',
                '120',
                '256',
                '2',
                String(768 * 1024),
                '/opt/agent-python/bin/python3',
                '/data/ws/abc.exec/script-1.py',
            ]);
        });

        it('текст оболочки не содержит путей и значений лимитов', () => {
            expect(cmd.args[1]).toContain('ulimit -t "$1" -n "$2" -f "$3"');
            expect(cmd.args[1]).toContain('exec nice -n 10 "$@"');
            expect(cmd.args[1]).not.toContain('/opt/agent-python');
        });

        it('окружение то же, что у soft через prlimit', () => {
            expect(cmd.env).toEqual(buildSandboxCommand('soft', input).env);
        });
    });

    it('секрет из process.env не попадает в env ни в одном режиме', () => {
        process.env.AGENT_SECRET_FOR_TEST = 'top-secret';
        for (const mode of ['strict', 'soft'] as const) {
            const cmd = buildSandboxCommand(mode, input);
            expect(JSON.stringify(cmd.env)).not.toContain('top-secret');
            expect(cmd.env).not.toHaveProperty('AGENT_SECRET_FOR_TEST');
            expect(cmd.args.join(' ')).not.toContain('top-secret');
        }
    });
});
