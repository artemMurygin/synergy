import { WorkspaceError, WorkspaceErrorCode } from './errors';

export interface SandboxLimitsInput {
    timeoutSec: number;
    memoryMb: number;
    cpuSec: number;
    maxFileBytes: number;
    outputMaxChars: number;
}

/** Лимиты запуска скрипта: время, память, процессор, размер файла, длина вывода. */
export class SandboxLimits {
    private constructor(
        readonly timeoutSec: number,
        readonly memoryMb: number,
        readonly cpuSec: number,
        readonly maxFileBytes: number,
        readonly outputMaxChars: number,
    ) {
        Object.freeze(this);
    }

    /** `workspaceMaxBytes` — лимит размера рабочей папки: файл скрипта не может быть больше него. */
    static of(input: SandboxLimitsInput, workspaceMaxBytes: number): SandboxLimits {
        for (const [field, value] of Object.entries(input)) {
            if (!Number.isInteger(value) || value <= 0) {
                throw new WorkspaceError(
                    WorkspaceErrorCode.InvalidLimits,
                    `Лимит ${field} должен быть положительным целым числом`,
                );
            }
        }
        if (input.maxFileBytes > workspaceMaxBytes) {
            throw new WorkspaceError(
                WorkspaceErrorCode.InvalidLimits,
                'Лимит maxFileBytes не может превышать лимит размера рабочей папки',
            );
        }
        return new SandboxLimits(
            input.timeoutSec,
            input.memoryMb,
            input.cpuSec,
            input.maxFileBytes,
            input.outputMaxChars,
        );
    }
}
