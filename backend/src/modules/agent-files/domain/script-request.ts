import { WorkspaceError, WorkspaceErrorCode } from './errors';
import { WorkspaceFileName } from './workspace-file-name';

export const SCRIPT_LANGUAGES = ['python', 'node'] as const;
export type ScriptLanguage = (typeof SCRIPT_LANGUAGES)[number];

export const MAX_SCRIPT_CODE_LENGTH = 100_000;

export interface ScriptRequestInput {
    language: string;
    code?: string;
    file?: string;
    timeoutSec?: number;
}

export interface ScriptRequestOptions {
    defaultTimeoutSec: number;
    maxTimeoutSec: number;
}

/** Запрос на запуск скрипта от модели: язык, ровно один из текста или файла, таймаут. */
export class ScriptRequest {
    private constructor(
        readonly language: ScriptLanguage,
        readonly code: string | null,
        readonly file: WorkspaceFileName | null,
        readonly timeoutSec: number,
    ) {
        Object.freeze(this);
    }

    static of(input: ScriptRequestInput, options: ScriptRequestOptions): ScriptRequest {
        const language = SCRIPT_LANGUAGES.find((candidate) => candidate === input.language);
        if (language === undefined) {
            throw invalid('Язык скрипта должен быть python или node');
        }
        if ((input.code === undefined) === (input.file === undefined)) {
            throw invalid('Укажите ровно одно из полей: code или file');
        }
        if (input.code !== undefined) {
            if (input.code.trim().length === 0) throw invalid('Код скрипта пустой');
            if (input.code.length > MAX_SCRIPT_CODE_LENGTH) {
                throw invalid(
                    `Код скрипта длиннее ${String(MAX_SCRIPT_CODE_LENGTH)} символов: сохраните его в файл`,
                );
            }
        }
        const timeoutSec = input.timeoutSec ?? options.defaultTimeoutSec;
        if (!Number.isInteger(timeoutSec) || timeoutSec < 1 || timeoutSec > options.maxTimeoutSec) {
            throw invalid(`timeoutSec должен быть от 1 до ${String(options.maxTimeoutSec)}`);
        }
        const file = input.file === undefined ? null : WorkspaceFileName.of(input.file);
        return new ScriptRequest(language, input.code ?? null, file, timeoutSec);
    }
}

function invalid(message: string): WorkspaceError {
    return new WorkspaceError(WorkspaceErrorCode.InvalidScript, message);
}
