import { basename, dirname } from 'node:path';
import type { IsolationMode } from '../domain/isolation-mode';
import type { SandboxLimits } from '../domain/sandbox-limits';
import type { SoftLimiter } from './sandbox-probe';

export interface SandboxCommandSpec {
    /** Путь к bwrap. */
    bwrap: string;
    command: string;
    args: readonly string[];
    /** Каталоги, доступные на запись (bind по тому же пути). */
    writableDirs: readonly string[];
    /** Дополнительные каталоги только для чтения. */
    readOnlyDirs?: readonly string[];
    env: Readonly<Record<string, string>>;
    chdir?: string;
}

const SYSTEM_READ_ONLY = ['/usr', '/lib', '/lib64', '/bin', '/sbin', '/etc/fonts', '/opt'];

/** Команда bubblewrap: все пространства имён (в т.ч. сеть) изолированы, окружение очищено. */
function buildBwrapCommand(spec: SandboxCommandSpec): { command: string; args: string[] } {
    const args = ['--unshare-all', '--die-with-parent', '--new-session', '--clearenv'];
    for (const dir of [...SYSTEM_READ_ONLY, ...(spec.readOnlyDirs ?? [])]) {
        args.push('--ro-bind-try', dir, dir);
    }
    for (const dir of spec.writableDirs) args.push('--bind', dir, dir);
    args.push('--tmpfs', '/tmp', '--proc', '/proc', '--dev', '/dev');
    for (const [key, value] of Object.entries(spec.env)) args.push('--setenv', key, value);
    if (spec.chdir !== undefined) args.push('--chdir', spec.chdir);
    args.push('--', spec.command, ...spec.args);
    return { command: spec.bwrap, args };
}

export interface SandboxCommandInput {
    /** Рабочая папка запуска (в strict монтируется в /work). */
    workDir: string;
    /** Служебный HOME/TMPDIR (вне учёта папки). */
    execDir: string;
    interpreter: string;
    scriptPath: string;
    limits: SandboxLimits;
    nodeModulesDir: string;
    /** Только для soft: без `prlimit` (macOS) лимиты ставит `ulimit` оболочки. По умолчанию `prlimit`. */
    softLimiter?: SoftLimiter;
}

export interface SandboxCommand {
    command: string;
    args: string[];
    env: Record<string, string>;
}

const NOFILE_LIMIT = 256;
const NICE_LEVEL = '10';
const SANDBOX_WORK_DIR = '/work';
const SANDBOX_EXEC_DIR = '/exec';
const SANDBOX_TMP_DIR = '/tmp';
const BASE_PATH = '/usr/local/bin:/usr/bin:/bin';
const ULIMIT_BLOCK_BYTES = 512;
/**
 * Лимиты передаются позиционными аргументами, не подставляются в текст команды.
 * `ulimit -v` на macOS не поддерживается ядром, поэтому его отказ не прерывает запуск.
 */
const ULIMIT_SCRIPT =
    'ulimit -t "$1" -n "$2" -f "$3" || exit 125; ulimit -v "$4" 2>/dev/null; shift 4; exec nice -n 10 "$@"';

/**
 * Две формы:
 * - `buildSandboxCommand(mode, input)` - команда запуска скрипта (strict: bwrap + prlimit + nice,
 *   soft: prlimit + nice); окружение только из белого списка, `process.env` не читается;
 * - `buildSandboxCommand(spec)` - обёртка bwrap для произвольной команды (LibreOffice).
 */
export function buildSandboxCommand(
    mode: IsolationMode,
    input: SandboxCommandInput,
): SandboxCommand;
export function buildSandboxCommand(spec: SandboxCommandSpec): { command: string; args: string[] };
export function buildSandboxCommand(
    first: IsolationMode | SandboxCommandSpec,
    input?: SandboxCommandInput,
): SandboxCommand | { command: string; args: string[] } {
    if (typeof first !== 'string') return buildBwrapCommand(first);
    if (input === undefined) throw new Error('Не заданы параметры запуска скрипта');
    return first === 'strict' ? strictCommand(input) : softCommand(input);
}

function limitArgs(input: SandboxCommandInput): string[] {
    const { limits, interpreter } = input;
    return [
        `--as=${String(limits.memoryMb * 1024 * 1024)}`,
        `--cpu=${String(limits.cpuSec)}`,
        `--nofile=${String(NOFILE_LIMIT)}`,
        `--fsize=${String(limits.maxFileBytes)}`,
        'nice',
        '-n',
        NICE_LEVEL,
        interpreter,
    ];
}

/** PATH скрипта: каталог интерпретатора (если путь абсолютный) и системные каталоги. */
function pathFor(interpreter: string): string {
    return interpreter.startsWith('/') ? `${dirname(interpreter)}:${BASE_PATH}` : BASE_PATH;
}

function softCommand(input: SandboxCommandInput): SandboxCommand {
    return {
        ...(input.softLimiter === 'ulimit'
            ? { command: '/bin/sh', args: ulimitArgs(input) }
            : { command: 'prlimit', args: [...limitArgs(input), input.scriptPath] }),
        env: {
            PATH: pathFor(input.interpreter),
            HOME: input.execDir,
            TMPDIR: input.execDir,
            LANG: 'C.UTF-8',
            NODE_PATH: input.nodeModulesDir,
            PYTHONDONTWRITEBYTECODE: '1',
        },
    };
}

function ulimitArgs(input: SandboxCommandInput): string[] {
    const { limits } = input;
    return [
        '-c',
        ULIMIT_SCRIPT,
        'sandbox',
        String(limits.cpuSec),
        String(NOFILE_LIMIT),
        String(Math.ceil(limits.maxFileBytes / ULIMIT_BLOCK_BYTES)),
        String(limits.memoryMb * 1024),
        input.interpreter,
        input.scriptPath,
    ];
}

/**
 * `/proc` скрипту не монтируется: в Docker и k8s свежий procfs внутри user namespace запрещён
 * (маскированные пути), а python и node без него работают.
 */
function strictCommand(input: SandboxCommandInput): SandboxCommand {
    const env: Record<string, string> = {
        PATH: pathFor(input.interpreter),
        HOME: SANDBOX_TMP_DIR,
        TMPDIR: SANDBOX_TMP_DIR,
        LANG: 'C.UTF-8',
        NODE_PATH: input.nodeModulesDir,
        PYTHONDONTWRITEBYTECODE: '1',
    };
    const args = [
        '--unshare-all',
        '--die-with-parent',
        '--new-session',
        '--clearenv',
        '--ro-bind',
        '/usr',
        '/usr',
        '--ro-bind-try',
        '/lib',
        '/lib',
        '--ro-bind-try',
        '/lib64',
        '/lib64',
        '--ro-bind-try',
        '/bin',
        '/bin',
        '--ro-bind-try',
        '/etc/fonts',
        '/etc/fonts',
    ];
    for (const dir of extraReadOnlyDirs(input)) args.push('--ro-bind', dir, dir);
    args.push(
        '--bind',
        input.workDir,
        SANDBOX_WORK_DIR,
        '--ro-bind',
        input.execDir,
        SANDBOX_EXEC_DIR,
        '--tmpfs',
        SANDBOX_TMP_DIR,
        '--dev',
        '/dev',
        '--chdir',
        SANDBOX_WORK_DIR,
    );
    for (const [key, value] of Object.entries(env)) args.push('--setenv', key, value);
    args.push('prlimit', ...limitArgs(input), `${SANDBOX_EXEC_DIR}/${basename(input.scriptPath)}`);
    return { command: 'bwrap', args, env };
}

/** Каталог интерпретатора (вне /usr) и node_modules: только чтение. */
function extraReadOnlyDirs(input: SandboxCommandInput): string[] {
    const dirs: string[] = [];
    if (input.interpreter.startsWith('/') && !input.interpreter.startsWith('/usr/')) {
        dirs.push(dirname(dirname(input.interpreter)));
    }
    dirs.push(input.nodeModulesDir);
    return [...new Set(dirs)];
}
