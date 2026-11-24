import { WorkspaceError, WorkspaceErrorCode } from '../domain/errors';

const MB = 1024 * 1024;

/** Пределы распаковки OOXML-архива (защита от zip-бомб). */
export interface ZipLimits {
    readonly maxTotalBytes: number;
    readonly maxEntryBytes: number;
    readonly maxEntries: number;
}

export const DEFAULT_ZIP_LIMITS: ZipLimits = {
    maxTotalBytes: 200 * MB,
    maxEntryBytes: 100 * MB,
    maxEntries: 5000,
};

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const EOCD_MIN_SIZE = 22;
const MAX_COMMENT = 0xffff;
const CENTRAL_HEADER_SIZE = 46;

/**
 * Проверяет по центральному каталогу, до распаковки, что заявленные размеры файлов архива
 * укладываются в лимиты. Нечитаемый каталог — «файл повреждён», превышение — ошибка с лимитом.
 */
export function assertZipWithinLimits(data: Buffer, limits: ZipLimits = DEFAULT_ZIP_LIMITS): void {
    const eocd = findEndOfCentralDirectory(data);
    const entryCount = data.readUInt16LE(eocd + 10);
    const directorySize = data.readUInt32LE(eocd + 12);
    const directoryOffset = data.readUInt32LE(eocd + 16);
    if (entryCount === 0xffff || directorySize === 0xffffffff || directoryOffset === 0xffffffff) {
        throw tooLarge(limits);
    }
    if (entryCount > limits.maxEntries) throw tooLarge(limits);

    let pos = directoryOffset;
    let total = 0;
    for (let i = 0; i < entryCount; i += 1) {
        if (
            pos + CENTRAL_HEADER_SIZE > data.length ||
            data.readUInt32LE(pos) !== CENTRAL_SIGNATURE
        ) {
            throw corrupted();
        }
        const size = data.readUInt32LE(pos + 24);
        if (size === 0xffffffff || size > limits.maxEntryBytes) throw tooLarge(limits);
        total += size;
        if (total > limits.maxTotalBytes) throw tooLarge(limits);
        const nameLength = data.readUInt16LE(pos + 28);
        const extraLength = data.readUInt16LE(pos + 30);
        const commentLength = data.readUInt16LE(pos + 32);
        pos += CENTRAL_HEADER_SIZE + nameLength + extraLength + commentLength;
    }
}

function findEndOfCentralDirectory(data: Buffer): number {
    const lowest = Math.max(0, data.length - EOCD_MIN_SIZE - MAX_COMMENT);
    for (let pos = data.length - EOCD_MIN_SIZE; pos >= lowest; pos -= 1) {
        if (data.readUInt32LE(pos) === EOCD_SIGNATURE) return pos;
    }
    throw corrupted();
}

function corrupted(): WorkspaceError {
    return new WorkspaceError(WorkspaceErrorCode.Corrupted, 'Файл повреждён');
}

function tooLarge(limits: ZipLimits): WorkspaceError {
    return new WorkspaceError(
        WorkspaceErrorCode.Corrupted,
        `Файл слишком велик после распаковки (лимит ${String(limits.maxTotalBytes / MB)} МБ)`,
    );
}
