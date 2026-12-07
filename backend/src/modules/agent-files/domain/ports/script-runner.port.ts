import type { IsolationMode } from '../isolation-mode';
import type { SandboxLimits } from '../sandbox-limits';
import type { ScriptRequest } from '../script-request';

export interface ScriptRunInput {
    workspaceId: string;
    /** Служебный HOME/TMPDIR скрипта (вне учёта папки). */
    execDir: string;
    request: ScriptRequest;
    limits: SandboxLimits;
    mode: IsolationMode;
}

export interface ScriptRunOutput {
    exitCode: number | null;
    stdoutStderr: string;
    truncatedChars: number;
    timedOut: boolean;
    durationMs: number;
}

/** Запуск процесса скрипта в рабочей папке; лимиты самой папки не проверяет. */
export abstract class ScriptRunnerPort {
    abstract run(input: ScriptRunInput): Promise<ScriptRunOutput>;
}
