import type { PinoLogger } from 'nestjs-pino';
import type { CatalogEditor } from '../../domain/catalog-editor';
import { CatalogEntityNotFoundError } from '../../domain/errors';
import { assertOrganisationDeletable, validateOrganisation } from '../../domain/organisation';
import type { CatalogEditAccessPort } from '../../domain/ports/catalog-edit-access.port';
import type {
    CatalogEditorQueryPort,
    OrganisationRow,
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

export interface OrganisationFields {
    readonly name: string;
}

export interface OrganisationView {
    readonly id: string;
    readonly name: string;
    readonly programsCount: number;
    readonly coursesCount: number;
    readonly version: number;
    readonly updatedAt: Date | null;
    readonly updatedBy: string | null;
}

function toView(row: OrganisationRow): OrganisationView {
    return {
        id: row.id,
        name: row.name,
        programsCount: row.programsCount,
        coursesCount: row.coursesCount,
        version: row.mark.version.value,
        updatedAt: row.mark.updatedAt,
        updatedBy: row.updatedByLogin,
    };
}

const ENTITY = 'организация';

/** Список, создание, переименование и удаление организаций (D15). */
export class ManageOrganisationsUseCase {
    constructor(
        private readonly access: CatalogEditAccessPort,
        private readonly store: CatalogReferenceStorePort,
        private readonly query: CatalogEditorQueryPort,
        private readonly queue: CatalogEditorQueuePort,
        private readonly logger: PinoLogger,
        private readonly now: Clock = () => new Date(),
    ) {
        this.logger.setContext(ManageOrganisationsUseCase.name);
    }

    async list(input: { editor: CatalogEditor }): Promise<OrganisationView[]> {
        await assertCanEdit(this.access, input.editor);
        return (await this.query.organisations()).map(toView);
    }

    /** `null` - организация удалена. */
    async apply(input: {
        editor: CatalogEditor;
        command: ReferenceCommand<OrganisationFields>;
    }): Promise<OrganisationView | null> {
        const { editor, command } = input;
        await assertCanEdit(this.access, editor);
        const existing = await this.query.organisations();
        const at = this.now();

        if (command.type === 'create') {
            const { name } = validateOrganisation(command.fields, existing);
            const id = await this.store.inTransaction(async (tx) => {
                const created = await tx.saveOrganisation({ id: null, name });
                const version = initialVersion();
                assertBumped(
                    await tx.bumpMark('organisation', created, version, editor, at),
                    version,
                );
                return created;
            });
            return this.view(id);
        }

        const { id } = command;
        if (command.type === 'delete') {
            await this.store.inTransaction(async (tx) => {
                const locked = await tx.lockOrganisation(id);
                if (locked === null) throw new CatalogEntityNotFoundError(ENTITY, id);
                const expected = expectVersion(locked.mark, command.expectedVersion);
                assertOrganisationDeletable(locked.programsCount + locked.coursesCount);
                await tx.deleteOrganisation(id);
                assertBumped(
                    await tx.bumpMark('organisation', id, expected, editor, at, true),
                    expected,
                );
            });
            return null;
        }

        const renamed = await this.store.inTransaction(async (tx) => {
            const locked = await tx.lockOrganisation(id);
            if (locked === null) throw new CatalogEntityNotFoundError(ENTITY, id);
            const expected = expectVersion(locked.mark, command.expectedVersion);
            const { name } = validateOrganisation(
                { name: command.fields.name ?? locked.name },
                existing,
                id,
            );
            await tx.saveOrganisation({ id, name });
            assertBumped(await tx.bumpMark('organisation', id, expected, editor, at), expected);
            return name !== locked.name;
        });
        if (renamed) {
            await this.queue.enqueueRebuild('organisation', id).catch((error: unknown) => {
                this.logger.warn(
                    { err: error, entityType: 'organisation', entityId: id },
                    'Failed to enqueue documents rebuild',
                );
            });
        }
        return this.view(id);
    }

    private async view(id: string): Promise<OrganisationView> {
        const row = (await this.query.organisations()).find((o) => o.id === id);
        if (row === undefined) throw new CatalogEntityNotFoundError(ENTITY, id);
        return toView(row);
    }
}
