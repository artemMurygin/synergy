import { FORMAT_GROUP_CODES } from '../../../price-policy-rag/domain/search/format-groups';
import {
    COURSE_PRICE_KINDS,
    COURSE_TARIFFS,
    EXAM_KINDS,
    PROGRAM_PRICE_KINDS,
    PROGRAM_PRICE_PERIODS,
} from '../../domain/catalog-edit';
import type { CatalogEditor } from '../../domain/catalog-editor';
import type { CatalogEditAccessPort } from '../../domain/ports/catalog-edit-access.port';
import type {
    CatalogEditorQueryPort,
    DictionaryRows,
} from '../../domain/ports/catalog-editor-query.port';
import { assertCanEdit } from '../reference-support';

/** Допустимые значения перечислений, которые редактор показывает в выпадающих списках. */
export interface CatalogEditorEnums {
    readonly courseTariffs: readonly string[];
    readonly programPricePeriods: readonly string[];
    readonly programPriceKinds: readonly string[];
    readonly coursePriceKinds: readonly string[];
    readonly examKinds: readonly string[];
    readonly formatGroups: readonly string[];
}

export interface CatalogEditorDictionaries {
    readonly dictionaries: DictionaryRows;
    readonly organisations: readonly { readonly id: string; readonly name: string }[];
    readonly enums: CatalogEditorEnums;
}

/** Справочники с `usageCount`, организации и перечисления для форм редактора. */
export class GetCatalogDictionariesUseCase {
    constructor(
        private readonly access: CatalogEditAccessPort,
        private readonly query: CatalogEditorQueryPort,
    ) {}

    async execute(input: { editor: CatalogEditor }): Promise<CatalogEditorDictionaries> {
        await assertCanEdit(this.access, input.editor);
        const [dictionaries, organisations] = await Promise.all([
            this.query.dictionaries(),
            this.query.organisations(),
        ]);
        return {
            dictionaries,
            organisations: organisations.map((o) => ({ id: o.id, name: o.name })),
            enums: {
                courseTariffs: COURSE_TARIFFS,
                programPricePeriods: PROGRAM_PRICE_PERIODS,
                programPriceKinds: PROGRAM_PRICE_KINDS,
                coursePriceKinds: COURSE_PRICE_KINDS,
                examKinds: EXAM_KINDS,
                formatGroups: FORMAT_GROUP_CODES,
            },
        };
    }
}
