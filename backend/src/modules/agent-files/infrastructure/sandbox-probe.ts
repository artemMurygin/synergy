import { execFile } from 'node:child_process';

export interface CommandResult {
    /** null — процесс убит сигналом или по таймауту. */
    exitCode: number | null;
}

export type CommandRunner = (
    command: string,
    args: readonly string[],
    options?: { env?: Record<string, string>; timeoutMs?: number },
) => Promise<CommandResult>;

export interface SandboxCapabilities {
    readonly strictAvailable: boolean;
    readonly officeAvailable: boolean;
    readonly pythonAvailable: boolean;
    readonly nodeAvailable: boolean;
}

export interface SandboxProbeOptions {
    readonly pythonBin: string;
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
    '/usr/bin/true',
];

/** Запуск команды без оболочки; ошибки запуска превращаются в исключение, их ловит SandboxProbe. */
export const defaultCommandRunner: CommandRunner = (command, args, options) =>
    new Promise((resolve, reject) => {
        execFile(
            command,
            [...args],
            {
                env: options?.env ?? process.env,
                timeout: options?.timeoutMs ?? PROBE_TIMEOUT_MS,
                windowsHide: true,
            },
            (error) => {
                if (error === null) {
                    resolve({ exitCode: 0 });
                    return;
                }
                const code = (error as NodeJS.ErrnoException & { code?: unknown }).code;
                if (typeof code === 'number') {
                    resolve({ exitCode: code });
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
        const { pythonBin, nodeModulesDir } = this.options;
        const [strictAvailable, soffice, pdftoppm, pythonAvailable, nodeAvailable] =
            await Promise.all([
                this.succeeds('bwrap', BWRAP_PROBE_ARGS),
                this.succeeds('soffice', ['--version']),
                this.succeeds('pdftoppm', ['-v']),
                this.succeeds(pythonBin, ['-c', 'import openpyxl, pandas, docx']),
                this.succeeds('node', ['-e', "require('docx'); require('exceljs')"], {
                    ...(process.env as Record<string, string>),
                    NODE_PATH: nodeModulesDir,
                }),
            ]);
        return {
            strictAvailable,
            officeAvailable: soffice && pdftoppm,
            pythonAvailable,
            nodeAvailable,
        };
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
