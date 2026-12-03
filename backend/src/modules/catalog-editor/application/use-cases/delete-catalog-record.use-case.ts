import { Injectable } from '@nestjs/common';
import type { CatalogEditor } from '../../domain/catalog-editor';
import {
    CatalogEditConflictError,
    CatalogEditForbiddenError,
    CatalogRecordNotFoundError,
} from '../../domain/errors';
import { CatalogEditAccessPort } from '../../domain/ports/catalog-edit-access.port';
import { CatalogEditorStorePort } from '../../domain/ports/catalog-editor-store.port';
import { RecordVersion } from '../../domain/record-version';

export interface DeleteCatalogRecordInput {
    readonly editor: CatalogEditor;
    readonly sourceId: string;
    readonly expectedVersion: number;
}

/** Удаление записи (D14): проверка версии, каскад, отметка `is_deleted`. Документ уходит с записью. */
@Injectable()
export class DeleteCatalogRecordUseCase {
    constructor(
        private readonly access: CatalogEditAccessPort,
        private readonly store: CatalogEditorStorePort,
    ) {}

    async execute(input: DeleteCatalogRecordInput): Promise<void> {
        const { editor, sourceId, expectedVersion } = input;
        if (!(await this.access.canEdit(editor.userId))) throw new CatalogEditForbiddenError();

        let stale: CatalogEditConflictError | null = null;
        try {
            await this.store.inTransaction(async (tx) => {
                const record = await tx.loadRecordForUpdate(sourceId);
                if (record === null) throw new CatalogRecordNotFoundError(sourceId);
                if (record.version.value !== expectedVersion) {
                    throw new CatalogEditConflictError(
                        expectedVersion,
                        record.version.value,
                        record,
                    );
                }
                const expected = RecordVersion.of(expectedVersion);
                await tx.deleteRecord(record);
                const isMarked = await tx.bumpMark(
                    record.ownerType,
                    record.sourceId,
                    expected,
                    editor,
                    new Date(),
                    true,
                );
                if (!isMarked)
                    throw new CatalogEditConflictError(expectedVersion, undefined, record);
            });
        } catch (error) {
            if (error instanceof CatalogEditConflictError) stale = error;
            else throw error;
        }
        if (stale !== null) throw stale;
    }
}
