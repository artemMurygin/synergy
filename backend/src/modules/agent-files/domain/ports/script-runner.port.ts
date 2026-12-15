export interface ScriptRunInput {
    workspaceDir: string;
    scriptPath: string;
    timeoutSec: number;
}

export interface ScriptRunOutput {
    exitCode: number | null;
    /** Объединённый stdout и stderr. */
    output: string;
    truncated: boolean;
    timedOut: boolean;
    durationMs: number;
}

/** Запуск процесса скрипта в рабочей папке; лимиты самой папки не проверяет. */
export abstract class ScriptRunnerPort {
    abstract run(input: ScriptRunInput): Promise<ScriptRunOutput>;
}
