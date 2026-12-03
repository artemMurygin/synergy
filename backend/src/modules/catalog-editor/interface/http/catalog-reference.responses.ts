import { ApiProperty } from '@nestjs/swagger';
import type { CatalogEditorDictionaries } from '../../application/use-cases/get-catalog-dictionaries.use-case';
import type { DictionaryEntryView } from '../../application/use-cases/manage-dictionaries.use-case';
import type { OrganisationView } from '../../application/use-cases/manage-organisations.use-case';
import type { QualificationProjectView } from '../../application/use-cases/manage-qualification-projects.use-case';
import type { DictionaryKind } from '../../domain/dictionary-entry';

export class OrganisationResponse {
    @ApiProperty() id!: string;
    @ApiProperty() name!: string;
    @ApiProperty() programsCount!: number;
    @ApiProperty() coursesCount!: number;
    @ApiProperty() version!: number;
    @ApiProperty({ type: String, format: 'date-time', nullable: true }) updatedAt!: string | null;
    @ApiProperty({ type: String, nullable: true }) updatedBy!: string | null;
}

export class QualificationProjectResponse {
    @ApiProperty() id!: string;
    @ApiProperty({ type: String, nullable: true }) faculty!: string | null;
    @ApiProperty() name!: string;
    @ApiProperty({ type: String, nullable: true }) intro!: string | null;
    @ApiProperty({ type: Number, nullable: true, description: 'Рубли' }) price!: number | null;
    @ApiProperty({ type: String, nullable: true }) paymentOptions!: string | null;
    @ApiProperty({ type: String, nullable: true }) duration!: string | null;
    @ApiProperty({ type: String, nullable: true }) presentation!: string | null;
    @ApiProperty({ type: String, nullable: true }) curriculum!: string | null;
    @ApiProperty({ type: String, nullable: true }) shortDescription!: string | null;
    @ApiProperty({ type: String, nullable: true }) notes!: string | null;
    @ApiProperty() programsCount!: number;
    @ApiProperty() version!: number;
    @ApiProperty({ type: String, format: 'date-time', nullable: true }) updatedAt!: string | null;
    @ApiProperty({ type: String, nullable: true }) updatedBy!: string | null;
}

export class DictionaryEntryResponse {
    @ApiProperty() id!: number;
    @ApiProperty() code!: string;
    @ApiProperty() name!: string;
    @ApiProperty() sortOrder!: number;
    @ApiProperty() usageCount!: number;
    @ApiProperty({ type: [String], required: false, description: 'Только у форм обучения' })
    groups?: string[];
    @ApiProperty() version!: number;
    @ApiProperty({ type: String, format: 'date-time', nullable: true }) updatedAt!: string | null;
    @ApiProperty({ type: String, nullable: true }) updatedBy!: string | null;
}

export class CatalogDictionariesResponse {
    @ApiProperty({
        type: 'object',
        description: 'programLevels, studyFormats, admissionBases, courseKinds',
        additionalProperties: { type: 'array', items: { type: 'object' } },
    })
    dictionaries!: Record<string, DictionaryEntryResponse[]>;
    @ApiProperty({ type: 'array', items: { type: 'object' } })
    organisations!: { id: string; name: string }[];
    @ApiProperty({ type: 'object', additionalProperties: true }) enums!: Record<string, unknown>;
}

export class EditImpactResponse {
    @ApiProperty() programs!: number;
    @ApiProperty() courses!: number;
}

const iso = (date: Date | null): string | null => date?.toISOString() ?? null;

export function toOrganisationResponse(view: OrganisationView): OrganisationResponse {
    return { ...view, updatedAt: iso(view.updatedAt) };
}

export function toProjectResponse(view: QualificationProjectView): QualificationProjectResponse {
    return { ...view, updatedAt: iso(view.updatedAt) };
}

export function toDictionaryEntryResponse(view: DictionaryEntryView): DictionaryEntryResponse {
    return {
        id: view.id,
        code: view.code,
        name: view.name,
        sortOrder: view.sortOrder,
        usageCount: view.usageCount,
        ...(view.groups === undefined ? {} : { groups: [...view.groups] }),
        version: view.version,
        updatedAt: iso(view.updatedAt),
        updatedBy: view.updatedBy,
    };
}

const DICTIONARY_KEYS: Readonly<Record<DictionaryKind, string>> = {
    program_level: 'programLevels',
    study_format: 'studyFormats',
    admission_base: 'admissionBases',
    course_kind: 'courseKinds',
};

export function toDictionariesResponse(
    data: CatalogEditorDictionaries,
): CatalogDictionariesResponse {
    const entries = (kind: DictionaryKind): DictionaryEntryResponse[] =>
        data.dictionaries[kind].map((row) =>
            toDictionaryEntryResponse({
                id: row.id,
                code: row.code,
                name: row.name,
                sortOrder: row.sortOrder,
                usageCount: row.usageCount,
                ...(row.groups === undefined ? {} : { groups: row.groups }),
                version: row.mark.version.value,
                updatedAt: row.mark.updatedAt,
                updatedBy: row.updatedByLogin,
            }),
        );
    return {
        dictionaries: Object.fromEntries(
            (Object.keys(DICTIONARY_KEYS) as DictionaryKind[]).map((kind) => [
                DICTIONARY_KEYS[kind],
                entries(kind),
            ]),
        ),
        organisations: [...data.organisations],
        enums: { ...data.enums },
    };
}
