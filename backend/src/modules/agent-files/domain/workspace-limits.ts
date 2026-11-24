import { WorkspaceError, WorkspaceErrorCode } from './errors';

const BYTES_IN_MEGABYTE = 1024 * 1024;

/** Лимиты рабочей папки одного запуска: число файлов и суммарный размер. */
export class WorkspaceLimits {
    private constructor(
        readonly maxFiles: number,
        readonly maxBytes: number,
    ) {
        Object.freeze(this);
    }

    static of(input: { maxFiles: number; maxBytes: number }): WorkspaceLimits {
        for (const [field, value] of Object.entries(input)) {
            if (!Number.isInteger(value) || value <= 0) {
                throw new WorkspaceError(
                    WorkspaceErrorCode.InvalidLimits,
                    `Лимит ${field} должен быть положительным целым числом`,
                );
            }
        }
        return new WorkspaceLimits(input.maxFiles, input.maxBytes);
    }

    static fromMegabytes(input: { maxFiles: number; maxMegabytes: number }): WorkspaceLimits {
        return WorkspaceLimits.of({
            maxFiles: input.maxFiles,
            maxBytes: input.maxMegabytes * BYTES_IN_MEGABYTE,
        });
    }
}
