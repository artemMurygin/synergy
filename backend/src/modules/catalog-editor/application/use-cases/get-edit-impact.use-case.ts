import type { CatalogEditor } from '../../domain/catalog-editor';
import type { EditImpact } from '../../domain/edit-impact';
import type { CatalogEditAccessPort } from '../../domain/ports/catalog-edit-access.port';
import type {
    CatalogEditorQueryPort,
    ImpactEntity,
} from '../../domain/ports/catalog-editor-query.port';
import { assertCanEdit } from '../reference-support';

/** Сколько программ и курсов затронет правка сущности (D13). */
export class GetEditImpactUseCase {
    constructor(
        private readonly access: CatalogEditAccessPort,
        private readonly query: CatalogEditorQueryPort,
    ) {}

    async execute(input: {
        editor: CatalogEditor;
        entity: ImpactEntity;
        id: string;
    }): Promise<EditImpact> {
        await assertCanEdit(this.access, input.editor);
        return this.query.impact(input.entity, input.id);
    }
}
