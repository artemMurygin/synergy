export interface ScriptRunInput {
    workspaceDir: string;
    scriptPath: string;
    timeoutSec: number;
    /** Прерывание запуска: процесс убивается, результат без кода выхода. */
    signal?: AbortSignal;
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
