/** Право на редактор каталога (`catalog.edit`): читается на каждый вызов. */
export abstract class CatalogEditAccessPort {
    abstract canEdit(userId: string): Promise<boolean>;
}
