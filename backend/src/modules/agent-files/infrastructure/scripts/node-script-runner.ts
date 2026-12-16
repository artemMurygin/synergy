import { delimiter, dirname, join, sep } from 'node:path';
import {
    ScriptRunnerPort,
    type ScriptRunInput,
    type ScriptRunOutput,
} from '../../domain/ports/script-runner.port';
import { runProcess, type ProcessResult, type RunProcessOptions } from './run-process';

export type RunProcessFn = (
    command: string,
    args: readonly string[],
    options: RunProcessOptions,
) => Promise<ProcessResult>;

export interface NodeScriptRunnerOptions {
    memoryMb: number;
    outputMaxChars: number;
    /** Каталог бренда: скрипту доступен на чтение (без записи), `lib` — в `NODE_PATH`. */
    brandRoot: string;
    /** Внедряемый запуск процесса (в тестах). */
    run?: RunProcessFn;
    /** Каталог node_modules с библиотеками скриптов; по умолчанию — найденный по `exceljs`. */
    librariesDir?: string;
    /** Версия Node процесса скрипта; по умолчанию — текущая. */
    nodeVersion?: string;
}

const NET_PERMISSION_MIN_NODE_MAJOR = 25;

/** Флаг `--allow-net` есть с Node 25; более старый Node его не знает и сеть не ограничивает. */
export function supportsNetPermissionFlag(nodeVersion: string = process.versions.node): boolean {
    return Number.parseInt(nodeVersion.split('.')[0] ?? '0', 10) >= NET_PERMISSION_MIN_NODE_MAJOR;
}

/**
 * Запуск скрипта процессом Node с моделью разрешений: чтение — папка запуска, библиотеки и каталог бренда,
 * запись — только папка запуска; сеть разрешена, дочерние процессы, воркеры и аддоны — нет.
 * Окружение процесса — только `NODE_PATH` (библиотеки и `<brandRoot>/lib`). Ненулевой код выхода — результат, а не ошибка.
 */
export class NodeScriptRunner extends ScriptRunnerPort {
    private readonly librariesDir: string;
    private readonly run_: RunProcessFn;
    private readonly netFlags: readonly string[];

    constructor(private readonly options: NodeScriptRunnerOptions) {
        super();
        this.librariesDir = options.librariesDir ?? resolveLibrariesDir();
        this.run_ = options.run ?? runProcess;
        this.netFlags = supportsNetPermissionFlag(options.nodeVersion) ? ['--allow-net'] : [];
    }

    async run(input: ScriptRunInput): Promise<ScriptRunOutput> {
        const result = await this.run_(
            process.execPath,
            [
                '--permission',
                // Повторяемый флаг, а не список через запятую: запятая поддерживается не всеми версиями Node.
                `--allow-fs-read=${input.workspaceDir}`,
                `--allow-fs-read=${this.librariesDir}`,
                `--allow-fs-read=${this.options.brandRoot}`,
                `--allow-fs-write=${input.workspaceDir}`,
                ...this.netFlags,
                `--max-old-space-size=${String(this.options.memoryMb)}`,
                input.scriptPath,
            ],
            {
                cwd: input.workspaceDir,
                env: {
                    NODE_PATH: [this.librariesDir, join(this.options.brandRoot, 'lib')].join(
                        delimiter,
                    ),
                },
                timeoutMs: input.timeoutSec * 1000,
                outputMaxChars: this.options.outputMaxChars,
                ...(input.signal === undefined ? {} : { signal: input.signal }),
            },
        );
        return {
            exitCode: result.exitCode,
            output: result.output,
            truncated: result.discardedChars > 0,
            timedOut: result.timedOut,
            durationMs: result.durationMs,
        };
    }
}

/** Каталог `node_modules`, в котором лежит `exceljs`. */
function resolveLibrariesDir(): string {
    let current = dirname(require.resolve('exceljs'));
    const marker = `${sep}node_modules`;
    const index = current.lastIndexOf(`${marker}${sep}`);
    if (index >= 0) return current.slice(0, index) + marker;
    while (dirname(current) !== current) {
        if (current.endsWith(marker)) return current;
        current = dirname(current);
    }
    return join(process.cwd(), 'node_modules');
}
