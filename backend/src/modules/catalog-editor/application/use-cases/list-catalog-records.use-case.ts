import { Injectable } from '@nestjs/common';
import type { CatalogEditor } from '../../domain/catalog-editor';
import { CatalogEditForbiddenError } from '../../domain/errors';
import { CatalogEditAccessPort } from '../../domain/ports/catalog-edit-access.port';
import {
    CatalogEditorQueryPort,
    type CatalogRecordListQuery,
    type CatalogRecordPage,
} from '../../domain/ports/catalog-editor-query.port';

export interface ListCatalogRecordsInput {
    readonly editor: CatalogEditor;
    readonly query: CatalogRecordListQuery;
}

/** Страница записей каталога (D9): право, затем один запрос чтения. */
@Injectable()
export class ListCatalogRecordsUseCase {
    constructor(
        private readonly access: CatalogEditAccessPort,
        private readonly query: CatalogEditorQueryPort,
    ) {}

    async execute(input: ListCatalogRecordsInput): Promise<CatalogRecordPage> {
        if (!(await this.access.canEdit(input.editor.userId))) {
            throw new CatalogEditForbiddenError();
        }
        return this.query.list(input.query);
    }
}
