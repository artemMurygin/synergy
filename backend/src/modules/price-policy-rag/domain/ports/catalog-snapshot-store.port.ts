import type { TableCounts } from '../catalog-plan';
import type { CatalogSnapshot } from '../catalog-snapshot';

export interface ExportSnapshotOptions {
    readonly includeEmbeddings: boolean;
    readonly exportedAt: Date;
}

/** Снимок таблиц каталога: выгрузка и загрузка в пустую БД одной транзакцией. */
export abstract class CatalogSnapshotStorePort {
    abstract isCatalogEmpty(): Promise<boolean>;
    abstract exportSnapshot(options: ExportSnapshotOptions): Promise<CatalogSnapshot>;
    /** null — каталог уже не пуст (проверка под advisory lock), ничего не записано. */
    abstract importIntoEmptyCatalog(snapshot: CatalogSnapshot): Promise<TableCounts | null>;
}

/** Файл снимка: null, если файла нет. */
export abstract class CatalogSnapshotFilePort {
    abstract read(): Promise<CatalogSnapshot | null>;
    abstract write(snapshot: CatalogSnapshot): Promise<void>;
}
