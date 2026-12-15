import { WorkspaceError, WorkspaceErrorCode } from './errors';
import type { ScriptExecutionLimits } from './script-execution-limits';
import { WorkspaceFileName } from './workspace-file-name';

export const MAX_SCRIPT_CODE_LENGTH = 100_000;
export const SCRIPT_EXTENSIONS = ['.js', '.cjs', '.mjs'] as const;

export interface ScriptRequestInput {
    code?: string;
    fileName?: string;
    timeoutSec?: number;
}

/** Запрос на запуск JavaScript от модели: ровно одно из текста или файла, таймаут в пределах лимитов. */
export class ScriptRequest {
    private constructor(
        readonly code: string | null,
        readonly fileName: WorkspaceFileName | null,
        readonly timeoutSec: number,
    ) {
        Object.freeze(this);
    }

    static of(
        input: ScriptRequestInput,
        limits: Pick<ScriptExecutionLimits, 'timeoutSec' | 'timeoutMaxSec'>,
    ): ScriptRequest {
        if ((input.code === undefined) === (input.fileName === undefined)) {
            throw invalid('Укажите ровно одно из полей: code или fileName');
        }
        if (input.code !== undefined) {
            if (input.code.trim().length === 0) throw invalid('Код скрипта пустой');
            if (input.code.length > MAX_SCRIPT_CODE_LENGTH) {
                throw invalid(
                    `Код скрипта длиннее ${String(MAX_SCRIPT_CODE_LENGTH)} символов: сохраните его в файл`,
                );
            }
        }
        const timeoutSec = input.timeoutSec ?? limits.timeoutSec;
        if (!Number.isInteger(timeoutSec) || timeoutSec < 1 || timeoutSec > limits.timeoutMaxSec) {
            throw invalid(`timeoutSec должен быть от 1 до ${String(limits.timeoutMaxSec)}`);
        }
        let fileName: WorkspaceFileName | null = null;
        if (input.fileName !== undefined) {
            fileName = WorkspaceFileName.of(input.fileName);
            const lower = fileName.value.toLowerCase();
            if (!SCRIPT_EXTENSIONS.some((extension) => lower.endsWith(extension))) {
                throw invalid('Файл скрипта должен иметь расширение .js, .cjs или .mjs');
            }
        }
        return new ScriptRequest(input.code ?? null, fileName, timeoutSec);
    }
}

function invalid(message: string): WorkspaceError {
    return new WorkspaceError(WorkspaceErrorCode.InvalidScript, message);
}
