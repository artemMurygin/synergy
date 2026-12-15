import { WorkspaceError, WorkspaceErrorCode } from './errors';

export interface ScriptExecutionLimitsInput {
    timeoutSec: number;
    timeoutMaxSec: number;
    memoryMb: number;
    outputMaxChars: number;
    maxConcurrent: number;
    queueWaitSec: number;
}

/** Ограничения запуска скриптов: таймаут (по умолчанию и максимум), память, вывод, параллелизм, ожидание слота. */
export class ScriptExecutionLimits {
    private constructor(
        readonly timeoutSec: number,
        readonly timeoutMaxSec: number,
        readonly memoryMb: number,
        readonly outputMaxChars: number,
        readonly maxConcurrent: number,
        readonly queueWaitSec: number,
    ) {
        Object.freeze(this);
    }

    static of(input: ScriptExecutionLimitsInput): ScriptExecutionLimits {
        for (const [field, value] of Object.entries(input)) {
            if (!Number.isInteger(value) || value <= 0) {
                throw new WorkspaceError(
                    WorkspaceErrorCode.InvalidLimits,
                    `Лимит ${field} запуска скриптов должен быть положительным целым числом`,
                );
            }
        }
        if (input.timeoutSec > input.timeoutMaxSec) {
            throw new WorkspaceError(
                WorkspaceErrorCode.InvalidLimits,
                'timeoutSec запуска скриптов не может превышать timeoutMaxSec',
            );
        }
        return new ScriptExecutionLimits(
            input.timeoutSec,
            input.timeoutMaxSec,
            input.memoryMb,
            input.outputMaxChars,
            input.maxConcurrent,
            input.queueWaitSec,
        );
    }
}
