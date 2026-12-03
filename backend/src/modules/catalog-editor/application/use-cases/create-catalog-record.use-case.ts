import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { applyCatalogEdit, type RecordFieldsPatch } from '../../domain/catalog-edit';
import type { CatalogEditor } from '../../domain/catalog-editor';
import {
    emptyInfoSections,
    type CatalogRecord,
    type CourseFields,
    type ProgramFields,
    type RecordKind,
} from '../../domain/catalog-record';
import { unmarkedEntity } from '../../domain/entity-mark';
import { CatalogEditConflictError, CatalogEditForbiddenError } from '../../domain/errors';
import { CatalogEditAccessPort } from '../../domain/ports/catalog-edit-access.port';
import { CatalogEditorQueuePort } from '../../domain/ports/catalog-editor-queue.port';
import {
    CatalogEditorStorePort,
    type NewRecordInfo,
} from '../../domain/ports/catalog-editor-store.port';
import { RecordVersion } from '../../domain/record-version';
import { withNewMark, type CatalogRecordView } from '../catalog-record-view';
import { rebuildRecordDocument } from '../rebuild-record-document';

export interface CreateCatalogRecordInput {
    readonly editor: CatalogEditor;
    readonly kind: RecordKind;
    /** Поля записи как в PATCH (для программы допустим `qualificationProjectId`). */
    readonly fields: RecordFieldsPatch;
    readonly info?: NewRecordInfo;
}

const BLANK_PROGRAM: ProgramFields = {
    specialization: null,
    direction: null,
    profile: null,
    faculty: null,
    directionCode: null,
    level: null,
    governmentSupport: false,
    organisationId: null,
    qualificationDiploma: null,
    presentation: null,
    curriculum: null,
    notes: null,
};

const BLANK_COURSE: CourseFields = {
    name: '',
    direction: null,
    courseKind: null,
    organisationId: null,
    document: null,
    presentation: null,
    curriculum: null,
    notes: null,
};

function blankRecord(kind: RecordKind): CatalogRecord {
    return {
        ownerType: kind,
        ownerId: '',
        sourceId: '',
        version: RecordVersion.initial(),
        fields: kind === 'program' ? BLANK_PROGRAM : BLANK_COURSE,
        info: null,
        offers: [],
        exams: [],
        qualificationProjectId: null,
        mark: unmarkedEntity(kind, ''),
    };
}

/**
 * Создание записи (D14): проверка полей правилами правки, `source_id` max+1 под блокировкой
 * хранилища, документ и отметка в той же транзакции.
 */
@Injectable()
export class CreateCatalogRecordUseCase {
    constructor(
        private readonly access: CatalogEditAccessPort,
        private readonly store: CatalogEditorStorePort,
        private readonly queue: CatalogEditorQueuePort,
        private readonly logger: PinoLogger,
    ) {
        this.logger.setContext(CreateCatalogRecordUseCase.name);
    }

    async execute(input: CreateCatalogRecordInput): Promise<CatalogRecordView> {
        const { editor, kind } = input;
        if (!(await this.access.canEdit(editor.userId))) throw new CatalogEditForbiddenError();

        const outcome = await this.store.inTransaction(async (tx) => {
            const dictionaries = await tx.readDictionaries();
            // Те же проверки, что у правки: обязательные поля, коды справочников, trim.
            // `notes: null` не даёт пустому телу упасть на «нет полей для изменения».
            const checked = applyCatalogEdit(
                blankRecord(kind),
                {
                    type: 'update-record',
                    expectedVersion: 1,
                    fields: { notes: null, ...input.fields },
                    info: input.info ?? {},
                },
                dictionaries,
            ).record;
            const info =
                input.info === undefined ? null : { ...emptyInfoSections(kind), ...input.info };
            const created = await tx.insertRecord(
                kind,
                checked.fields,
                info,
                checked.qualificationProjectId,
            );
            const at = new Date();
            const expected = RecordVersion.initial();
            if (!(await tx.bumpMark(kind, created.sourceId, expected, editor, at))) {
                // Отметка с таким ключом уже есть: откатываем создание, чтобы не выдать чужой номер.
                throw new CatalogEditConflictError(expected.value);
            }
            const isContentChanged = await rebuildRecordDocument(tx, created);
            const login = await tx.userLogin(editor.userId);
            return {
                view: withNewMark(created, kind, expected, editor, at, false, login),
                isContentChanged,
            };
        });

        if (outcome.isContentChanged) {
            await this.queue.enqueueEmbeddings().catch((error: unknown) => {
                this.logger.warn({ err: error, kind }, 'Failed to enqueue embeddings refresh');
            });
        }
        return outcome.view;
    }
}
