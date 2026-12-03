import type { CatalogEditor } from '../domain/catalog-editor';
import type { EntityMark } from '../domain/entity-mark';
import { CatalogEditConflictError, CatalogEditForbiddenError } from '../domain/errors';
import type { CatalogEditAccessPort } from '../domain/ports/catalog-edit-access.port';
import { RecordVersion } from '../domain/record-version';

export type Clock = () => Date;

/** Право `catalog.edit` - первый шаг каждого use case (D4). */
export async function assertCanEdit(
    access: CatalogEditAccessPort,
    editor: CatalogEditor,
): Promise<void> {
    if (!(await access.canEdit(editor.userId))) {
        throw new CatalogEditForbiddenError();
    }
}

/** Сверяет версию команды с отметкой сущности под блокировкой; возвращает ожидаемую версию. */
export function expectVersion(mark: EntityMark, expectedVersion: number): RecordVersion {
    const expected = RecordVersion.of(expectedVersion);
    if (!mark.version.equals(expected)) {
        throw new CatalogEditConflictError(expected.value, mark.version.value);
    }
    return expected;
}

/** Версия-отметка при создании: отметки нет, версия 1. */
export function initialVersion(): RecordVersion {
    return RecordVersion.initial();
}

/** `bumpMark` вернул `false` - версию успели поменять между проверкой и записью. */
export function assertBumped(bumped: boolean, expected: RecordVersion): void {
    if (!bumped) {
        throw new CatalogEditConflictError(expected.value);
    }
}
