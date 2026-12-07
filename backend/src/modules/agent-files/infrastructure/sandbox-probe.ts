import { execFile } from 'node:child_process';

export interface CommandResult {
    /** null — процесс убит сигналом или по таймауту. */
    exitCode: number | null;
    stdout?: string;
}

export type CommandRunner = (
    command: string,
    args: readonly string[],
    options?: { env?: Record<string, string>; timeoutMs?: number },
) => Promise<CommandResult>;

/** Чем ограничивать ресурсы скрипта в soft-режиме: `prlimit` (Linux) или встроенный `ulimit` оболочки (macOS). */
export type SoftLimiter = 'prlimit' | 'ulimit';

export interface SandboxCapabilities {
    readonly strictAvailable: boolean;
    readonly officeAvailable: boolean;
    readonly pythonAvailable: boolean;
    readonly nodeAvailable: boolean;
    readonly softLimiter: SoftLimiter | null;
    /** Монтируется ли procfs внутри bwrap: без него LibreOffice в песочнице не работает. */
    readonly procMountAvailable: boolean;
    /** Абсолютный путь интерпретатора Python, найденного при пробе: PATH скрипта урезан. */
    readonly pythonPath: string | null;
}

export const NO_SANDBOX_CAPABILITIES: SandboxCapabilities = {
    strictAvailable: false,
    officeAvailable: false,
    pythonAvailable: false,
    nodeAvailable: false,
    softLimiter: null,
    procMountAvailable: false,
    pythonPath: null,
};

export interface SandboxProbeOptions {
    readonly pythonBin: string;
    readonly nodeBin: string;
    readonly nodeModulesDir: string;
}

const PROBE_TIMEOUT_MS = 30_000;

/** Корень bwrap пуст (tmpfs): без привязок `true` не находится, поэтому монтируем системные каталоги. */
export const BWRAP_PROBE_ARGS: readonly string[] = [
    '--unshare-all',
    '--die-with-parent',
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
    '--setenv',
    'PATH',
    '/usr/bin:/bin',
    'true',
];

export const BWRAP_PROC_PROBE_ARGS: readonly string[] = [
    ...BWRAP_PROBE_ARGS.slice(0, -1),
    '--proc',
    '/proc',
    'true',
];

export const ULIMIT_PROBE_ARGS: readonly string[] = ['-c', 'ulimit -t 60 -n 256 -f 1024'];

const PYTHON_PROBE_SCRIPT = 'import openpyxl, pandas, docx, sys; print(sys.executable)';

/** Запуск команды без оболочки; без `env` окружение наследуется. Ошибки запуска — исключение, его ловит SandboxProbe. */
export const defaultCommandRunner: CommandRunner = (command, args, options) =>
    new Promise((resolve, reject) => {
        execFile(
            command,
            [...args],
            {
                ...(options?.env === undefined ? {} : { env: options.env }),
                timeout: options?.timeoutMs ?? PROBE_TIMEOUT_MS,
                windowsHide: true,
            },
            (error, stdout) => {
                if (error === null) {
                    resolve({ exitCode: 0, stdout });
                    return;
                }
                if (typeof error.code === 'number') {
                    resolve({ exitCode: error.code, stdout });
                    return;
                }
                if (error.killed === true) {
                    resolve({ exitCode: null });
                    return;
                }
                reject(new Error(error.message, { cause: error }));
            },
        );
    });

/** Проверка окружения при старте: что из bwrap, LibreOffice, python и node реально работает. */
export class SandboxProbe {
    constructor(
        private readonly run: CommandRunner,
        private readonly options: SandboxProbeOptions,
    ) {}

    async detect(): Promise<SandboxCapabilities> {
        const { pythonBin, nodeBin, nodeModulesDir } = this.options;
        const [bwrap, procMount, prlimit, ulimit, soffice, pdftoppm, pythonPath, nodeAvailable] =
            await Promise.all([
                this.succeeds('bwrap', BWRAP_PROBE_ARGS),
                this.succeeds('bwrap', BWRAP_PROC_PROBE_ARGS),
                this.succeeds('prlimit', ['--version']),
                this.succeeds('/bin/sh', ULIMIT_PROBE_ARGS),
                this.succeeds('soffice', ['--version']),
                this.succeeds('pdftoppm', ['-v']),
                this.resolvePython(pythonBin),
                this.succeeds(nodeBin, ['-e', "require('docx'); require('exceljs')"], {
                    NODE_PATH: nodeModulesDir,
                }),
            ]);
        return {
            strictAvailable: bwrap && prlimit,
            officeAvailable: soffice && pdftoppm,
            pythonAvailable: pythonPath !== null,
            nodeAvailable,
            softLimiter: prlimit ? 'prlimit' : ulimit ? 'ulimit' : null,
            procMountAvailable: bwrap && procMount,
            pythonPath,
        };
    }

    private async resolvePython(pythonBin: string): Promise<string | null> {
        try {
            const result = await this.run(pythonBin, ['-c', PYTHON_PROBE_SCRIPT]);
            const path = result.stdout?.trim() ?? '';
            return result.exitCode === 0 && path.startsWith('/') ? path : null;
        } catch {
            return null;
        }
    }

    private async succeeds(
        command: string,
        args: readonly string[],
        env?: Record<string, string>,
    ): Promise<boolean> {
        try {
            const result = await this.run(command, args, env === undefined ? undefined : { env });
            return result.exitCode === 0;
        } catch {
            return false;
        }
    }
}
