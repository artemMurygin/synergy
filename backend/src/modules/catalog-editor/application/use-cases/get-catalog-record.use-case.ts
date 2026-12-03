import { Injectable } from '@nestjs/common';
import type { CatalogEditor } from '../../domain/catalog-editor';
import { CatalogEditForbiddenError, CatalogRecordNotFoundError } from '../../domain/errors';
import { CatalogEditAccessPort } from '../../domain/ports/catalog-edit-access.port';
import { CatalogEditorStorePort } from '../../domain/ports/catalog-editor-store.port';
import type { CatalogRecordView } from '../catalog-record-view';

export interface GetCatalogRecordInput {
    readonly editor: CatalogEditor;
    readonly sourceId: string;
}

/** Запись целиком с вариантами, ценами, описанием и версией. */
@Injectable()
export class GetCatalogRecordUseCase {
    constructor(
        private readonly access: CatalogEditAccessPort,
        private readonly store: CatalogEditorStorePort,
    ) {}

    async execute(input: GetCatalogRecordInput): Promise<CatalogRecordView> {
        if (!(await this.access.canEdit(input.editor.userId))) {
            throw new CatalogEditForbiddenError();
        }
        const record = await this.store.inTransaction((tx) =>
            tx.loadRecordForUpdate(input.sourceId),
        );
        if (record === null) throw new CatalogRecordNotFoundError(input.sourceId);
        return record;
    }
}
