import type { CatalogEditor } from '../../domain/catalog-editor';
import { CatalogEntityNotFoundError } from '../../domain/errors';
import type { CatalogEditAccessPort } from '../../domain/ports/catalog-edit-access.port';
import type {
    CatalogEditorQueryPort,
    QualificationProjectRow,
} from '../../domain/ports/catalog-editor-query.port';
import type { CatalogReferenceStorePort } from '../../domain/ports/catalog-reference-store.port';
import {
    assertQualificationProjectDeletable,
    validateQualificationProject,
    type QualificationProjectFields,
    type QualificationProjectInput,
} from '../../domain/qualification-project';
import type { ReferenceCommand } from '../../domain/reference-command';
import {
    assertBumped,
    assertCanEdit,
    expectVersion,
    initialVersion,
    type Clock,
} from '../reference-support';

export type QualificationProjectCommandFields = QualificationProjectInput;

export interface QualificationProjectView {
    readonly id: string;
    readonly faculty: string | null;
    readonly name: string;
    readonly intro: string | null;
    readonly price: number | null;
    readonly paymentOptions: string | null;
    readonly duration: string | null;
    readonly presentation: string | null;
    readonly curriculum: string | null;
    readonly shortDescription: string | null;
    readonly notes: string | null;
    readonly programsCount: number;
    readonly version: number;
    readonly updatedAt: Date | null;
    readonly updatedBy: string | null;
}

function toView(row: QualificationProjectRow): QualificationProjectView {
    return {
        id: row.id,
        faculty: row.faculty,
        name: row.name,
        intro: row.intro,
        price: row.price,
        paymentOptions: row.paymentOptions,
        duration: row.duration,
        presentation: row.presentation,
        curriculum: row.curriculum,
        shortDescription: row.shortDescription,
        notes: row.notes,
        programsCount: row.programsCount,
        version: row.mark.version.value,
        updatedAt: row.mark.updatedAt,
        updatedBy: row.updatedByLogin,
    };
}

/** Текущие поля проекта в виде ввода, поверх которого накладывается правка. */
function asInput(fields: QualificationProjectFields): QualificationProjectInput {
    return { ...fields, price: fields.price?.rubles ?? null };
}

const ENTITY = 'проект «Квалификация»';

/**
 * Список, создание, правка и удаление проектов «Квалификация» (D15).
 * Пересборка не ставится: проект в `summary` документа не входит.
 */
export class ManageQualificationProjectsUseCase {
    constructor(
        private readonly access: CatalogEditAccessPort,
        private readonly store: CatalogReferenceStorePort,
        private readonly query: CatalogEditorQueryPort,
        private readonly now: Clock = () => new Date(),
    ) {}

    async list(input: { editor: CatalogEditor }): Promise<QualificationProjectView[]> {
        await assertCanEdit(this.access, input.editor);
        return (await this.query.qualificationProjects()).map(toView);
    }

    /** `null` - проект удалён. */
    async apply(input: {
        editor: CatalogEditor;
        command: ReferenceCommand<QualificationProjectCommandFields>;
    }): Promise<QualificationProjectView | null> {
        const { editor, command } = input;
        await assertCanEdit(this.access, editor);
        const existing = await this.query.qualificationProjects();
        const at = this.now();

        if (command.type === 'create') {
            const fields = validateQualificationProject(command.fields, existing);
            const id = await this.store.inTransaction(async (tx) => {
                const created = await tx.saveProject({ id: null, fields });
                const version = initialVersion();
                assertBumped(
                    await tx.bumpMark('qualification_project', created, version, editor, at),
                    version,
                );
                return created;
            });
            return this.view(id);
        }

        const { id } = command;
        if (command.type === 'delete') {
            await this.store.inTransaction(async (tx) => {
                const locked = await tx.lockProject(id);
                if (locked === null) throw new CatalogEntityNotFoundError(ENTITY, id);
                const expected = expectVersion(locked.mark, command.expectedVersion);
                assertQualificationProjectDeletable(locked.programsCount);
                await tx.deleteProject(id);
                assertBumped(
                    await tx.bumpMark('qualification_project', id, expected, editor, at, true),
                    expected,
                );
            });
            return null;
        }

        await this.store.inTransaction(async (tx) => {
            const locked = await tx.lockProject(id);
            if (locked === null) throw new CatalogEntityNotFoundError(ENTITY, id);
            const expected = expectVersion(locked.mark, command.expectedVersion);
            const fields = validateQualificationProject(
                { ...asInput(locked.fields), ...command.fields },
                existing,
                id,
            );
            await tx.saveProject({ id, fields });
            assertBumped(
                await tx.bumpMark('qualification_project', id, expected, editor, at),
                expected,
            );
        });
        return this.view(id);
    }

    private async view(id: string): Promise<QualificationProjectView> {
        const row = (await this.query.qualificationProjects()).find((p) => p.id === id);
        if (row === undefined) throw new CatalogEntityNotFoundError(ENTITY, id);
        return toView(row);
    }
}
