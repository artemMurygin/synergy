import type { PinoLogger } from 'nestjs-pino';
import type { FormatGroup } from '../../../price-policy-rag/domain/search/format-groups';
import type { CatalogEditor } from '../../domain/catalog-editor';
import {
    assertDictionaryEntryDeletable,
    needsRebuild,
    validateDictionaryEntry,
    type DictionaryKind,
} from '../../domain/dictionary-entry';
import { CatalogEditDuplicateError, CatalogEntityNotFoundError } from '../../domain/errors';
import type { CatalogEditAccessPort } from '../../domain/ports/catalog-edit-access.port';
import type {
    CatalogEditorQueryPort,
    DictionaryEntryRow,
} from '../../domain/ports/catalog-editor-query.port';
import type { CatalogEditorQueuePort } from '../../domain/ports/catalog-editor-queue.port';
import type { CatalogReferenceStorePort } from '../../domain/ports/catalog-reference-store.port';
import type { ReferenceCommand } from '../../domain/reference-command';
import {
    assertBumped,
    assertCanEdit,
    expectVersion,
    initialVersion,
    type Clock,
} from '../reference-support';

export interface DictionaryEntryFields {
    readonly code: string;
    readonly name: string;
    /** При добавлении без порядка значение ставится в конец. */
    readonly sortOrder?: number;
    /** Только у форм обучения; при правке без группы прежние сохраняются. */
    readonly groups?: readonly string[];
}

export interface DictionaryEntryView {
    readonly id: number;
    readonly code: string;
    readonly name: string;
    readonly sortOrder: number;
    readonly usageCount: number;
    readonly groups?: readonly FormatGroup[];
    readonly version: number;
    readonly updatedAt: Date | null;
    readonly updatedBy: string | null;
}

function toView(row: DictionaryEntryRow): DictionaryEntryView {
    return {
        id: row.id,
        code: row.code,
        name: row.name,
        sortOrder: row.sortOrder,
        usageCount: row.usageCount,
        ...(row.groups === undefined ? {} : { groups: row.groups }),
        version: row.mark.version.value,
        updatedAt: row.mark.updatedAt,
        updatedBy: row.updatedByLogin,
    };
}

const ENTITY = 'значение справочника';

function parseId(raw: string): number {
    if (!/^\d+$/.test(raw)) throw new CatalogEntityNotFoundError(ENTITY, raw);
    return Number(raw);
}

/** Добавление, правка и удаление значений четырёх справочников (D15). */
export class ManageDictionariesUseCase {
    constructor(
        private readonly access: CatalogEditAccessPort,
        private readonly store: CatalogReferenceStorePort,
        private readonly query: CatalogEditorQueryPort,
        private readonly queue: CatalogEditorQueuePort,
        private readonly logger: PinoLogger,
        private readonly now: Clock = () => new Date(),
    ) {
        this.logger.setContext(ManageDictionariesUseCase.name);
    }

    /** `null` - значение удалено. */
    async apply(input: {
        editor: CatalogEditor;
        dictionary: DictionaryKind;
        command: ReferenceCommand<DictionaryEntryFields>;
    }): Promise<DictionaryEntryView | null> {
        const { editor, dictionary, command } = input;
        await assertCanEdit(this.access, editor);
        const existing = (await this.query.dictionaries())[dictionary];
        const at = this.now();

        if (command.type === 'create') {
            const sortOrder =
                command.fields.sortOrder ??
                existing.reduce((m, e) => Math.max(m, e.sortOrder), 0) + 1;
            const valid = validateDictionaryEntry(dictionary, { ...command.fields, sortOrder });
            this.assertCodeFree(existing, valid.code.value);
            const id = await this.store.inTransaction(async (tx) => {
                const created = await tx.saveDictionaryEntry(dictionary, {
                    id: null,
                    code: valid.code.value,
                    name: valid.name,
                    sortOrder: valid.sortOrder,
                    groups: valid.groups?.groups ?? null,
                });
                const version = initialVersion();
                assertBumped(
                    await tx.bumpMark(dictionary, String(created), version, editor, at),
                    version,
                );
                return created;
            });
            return this.view(dictionary, id);
        }

        const id = parseId(command.id);
        if (command.type === 'delete') {
            await this.store.inTransaction(async (tx) => {
                const locked = await tx.lockDictionaryEntry(dictionary, id);
                if (locked === null) throw new CatalogEntityNotFoundError(ENTITY, command.id);
                const expected = expectVersion(locked.mark, command.expectedVersion);
                assertDictionaryEntryDeletable(locked.programsCount + locked.coursesCount);
                await tx.deleteDictionaryEntry(dictionary, id);
                assertBumped(
                    await tx.bumpMark(dictionary, String(id), expected, editor, at, true),
                    expected,
                );
            });
            return null;
        }

        const rebuild = await this.store.inTransaction(async (tx) => {
            const locked = await tx.lockDictionaryEntry(dictionary, id);
            if (locked === null) throw new CatalogEntityNotFoundError(ENTITY, command.id);
            const expected = expectVersion(locked.mark, command.expectedVersion);
            const current = locked.entry;
            const patch = command.fields;
            const groups = patch.groups ?? current.groups;
            const valid = validateDictionaryEntry(dictionary, {
                code: patch.code ?? current.code,
                name: patch.name ?? current.name,
                sortOrder: patch.sortOrder ?? current.sortOrder,
                ...(groups === undefined ? {} : { groups }),
            });
            this.assertCodeFree(existing, valid.code.value, id);
            await tx.saveDictionaryEntry(dictionary, {
                id,
                code: valid.code.value,
                name: valid.name,
                sortOrder: valid.sortOrder,
                groups: valid.groups?.groups ?? null,
            });
            assertBumped(await tx.bumpMark(dictionary, String(id), expected, editor, at), expected);
            return needsRebuild(current, { name: valid.name, sortOrder: valid.sortOrder });
        });
        if (rebuild) {
            await this.queue.enqueueRebuild(dictionary, String(id)).catch((error: unknown) => {
                this.logger.warn(
                    { err: error, entityType: dictionary, entityId: String(id) },
                    'Failed to enqueue documents rebuild',
                );
            });
        }
        return this.view(dictionary, id);
    }

    private assertCodeFree(
        existing: readonly DictionaryEntryRow[],
        code: string,
        selfId?: number,
    ): void {
        if (existing.some((e) => e.id !== selfId && e.code === code)) {
            throw new CatalogEditDuplicateError(`код «${code}»`);
        }
    }

    private async view(dictionary: DictionaryKind, id: number): Promise<DictionaryEntryView> {
        const row = (await this.query.dictionaries())[dictionary].find((e) => e.id === id);
        if (row === undefined) throw new CatalogEntityNotFoundError(ENTITY, String(id));
        return toView(row);
    }
}
