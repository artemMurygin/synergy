import type { TableCounts } from '../../domain/catalog-plan';
import {
    type CatalogSnapshotFilePort,
    type CatalogSnapshotStorePort,
} from '../../domain/ports/catalog-snapshot-store.port';

export type SeedCatalogSnapshotResult =
    | { readonly status: 'seeded'; readonly counts: TableCounts; readonly hasEmbeddings: boolean }
    | { readonly status: 'skipped'; readonly reason: 'catalog-not-empty' | 'snapshot-missing' };

/** Первичная загрузка каталога из снимка: только в пустую БД, файл читается после проверки. */
export class SeedCatalogSnapshotUseCase {
    constructor(
        private readonly store: CatalogSnapshotStorePort,
        private readonly file: CatalogSnapshotFilePort,
    ) {}

    async execute(): Promise<SeedCatalogSnapshotResult> {
        if (!(await this.store.isCatalogEmpty())) {
            return { status: 'skipped', reason: 'catalog-not-empty' };
        }
        const snapshot = await this.file.read();
        if (snapshot === null) return { status: 'skipped', reason: 'snapshot-missing' };
        const counts = await this.store.importIntoEmptyCatalog(snapshot);
        if (counts === null) return { status: 'skipped', reason: 'catalog-not-empty' };
        return { status: 'seeded', counts, hasEmbeddings: snapshot.hasEmbeddings };
    }
}
