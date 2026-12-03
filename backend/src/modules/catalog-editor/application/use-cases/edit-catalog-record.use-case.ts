import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { applyCatalogEdit, type CatalogEditCommand } from '../../domain/catalog-edit';
import type { CatalogEditor } from '../../domain/catalog-editor';
import {
    CatalogEditConflictError,
    CatalogEditForbiddenError,
    CatalogRecordNotFoundError,
} from '../../domain/errors';
import { CatalogEditAccessPort } from '../../domain/ports/catalog-edit-access.port';
import { CatalogEditorQueuePort } from '../../domain/ports/catalog-editor-queue.port';
import { CatalogEditorStorePort } from '../../domain/ports/catalog-editor-store.port';
import { RecordVersion } from '../../domain/record-version';
import { withNewMark, type CatalogRecordView } from '../catalog-record-view';
import { rebuildRecordDocument } from '../rebuild-record-document';

export interface EditCatalogRecordInput {
    readonly editor: CatalogEditor;
    readonly sourceId: string;
    readonly command: CatalogEditCommand;
}

/** Правка записи одной транзакцией (D7): право, агрегат, проверка, запись, отметка, документ. */
@Injectable()
export class EditCatalogRecordUseCase {
    constructor(
        private readonly access: CatalogEditAccessPort,
        private readonly store: CatalogEditorStorePort,
        private readonly queue: CatalogEditorQueuePort,
        private readonly logger: PinoLogger,
    ) {
        this.logger.setContext(EditCatalogRecordUseCase.name);
    }

    async execute(input: EditCatalogRecordInput): Promise<CatalogRecordView> {
        const { editor, sourceId, command } = input;
        if (!(await this.access.canEdit(editor.userId))) throw new CatalogEditForbiddenError();

        let outcome: { view: CatalogRecordView; isContentChanged: boolean };
        try {
            outcome = await this.store.inTransaction(async (tx) => {
                const record = await tx.loadRecordForUpdate(sourceId);
                if (record === null) throw new CatalogRecordNotFoundError(sourceId);
                // Версия сверяется до разбора команды: устаревшая правка - 409 с актуальной записью.
                if (record.version.value !== command.expectedVersion) {
                    throw new CatalogEditConflictError(
                        command.expectedVersion,
                        record.version.value,
                        record,
                    );
                }
                const dictionaries = await tx.readDictionaries();
                const change = applyCatalogEdit(record, command, dictionaries);
                await tx.applyChange(record, change);
                const at = new Date();
                const expected = RecordVersion.of(command.expectedVersion);
                const isMarked = await tx.bumpMark(
                    record.ownerType,
                    record.sourceId,
                    expected,
                    editor,
                    at,
                );
                if (!isMarked) {
                    throw new CatalogEditConflictError(command.expectedVersion);
                }
                const isContentChanged = await rebuildRecordDocument(tx, change.record);
                const login = await tx.userLogin(editor.userId);
                return {
                    view: withNewMark(
                        change.record,
                        record.ownerType,
                        expected,
                        editor,
                        at,
                        false,
                        login,
                    ),
                    isContentChanged,
                };
            });
        } catch (error) {
            if (error instanceof CatalogEditConflictError && error.entity === undefined) {
                const current = await this.store.inTransaction((tx) =>
                    tx.loadRecordForUpdate(sourceId),
                );
                throw new CatalogEditConflictError(
                    error.expectedVersion,
                    current?.version.value ?? error.actualVersion,
                    current ?? undefined,
                );
            }
            throw error;
        }

        if (outcome.isContentChanged) {
            await this.queue.enqueueEmbeddings().catch((error: unknown) => {
                this.logger.warn({ err: error, sourceId }, 'Failed to enqueue embeddings refresh');
            });
        }
        return outcome.view;
    }
}
