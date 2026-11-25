import { describe, expect, it } from 'vitest';
import type { TableCounts } from '../../domain/catalog-plan';
import {
    CATALOG_SNAPSHOT_FORMAT,
    CATALOG_SNAPSHOT_VERSION,
    countSnapshotRows,
    type CatalogSnapshot,
} from '../../domain/catalog-snapshot';
import {
    CatalogSnapshotFilePort,
    CatalogSnapshotStorePort,
} from '../../domain/ports/catalog-snapshot-store.port';
import { emptyTableCounts } from '../test-doubles';
import { SeedCatalogSnapshotUseCase } from './seed-catalog-snapshot.use-case';

const SNAPSHOT: CatalogSnapshot = {
    format: CATALOG_SNAPSHOT_FORMAT,
    version: CATALOG_SNAPSHOT_VERSION,
    exportedAt: '2026-11-25T00:00:00.000Z',
    hasEmbeddings: false,
    dictionaries: { program_levels: [], study_formats: [], admission_bases: [], course_kinds: [] },
    tables: {
        organisation: [{ id: 'org', name: 'Синергия' }],
        qualification_project: [],
        program_info: [],
        programs: [],
        program_offers: [],
        offer_prices: [],
        program_exams: [],
        course_info: [],
        courses: [],
        course_offers: [],
        course_prices: [],
        search_documents: [],
    },
};

class FakeStore extends CatalogSnapshotStorePort {
    imported: CatalogSnapshot[] = [];

    constructor(
        private readonly isEmpty: boolean,
        private readonly isEmptyUnderLock = isEmpty,
    ) {
        super();
    }

    isCatalogEmpty(): Promise<boolean> {
        return Promise.resolve(this.isEmpty);
    }

    exportSnapshot(): Promise<CatalogSnapshot> {
        return Promise.resolve(SNAPSHOT);
    }

    importIntoEmptyCatalog(snapshot: CatalogSnapshot): Promise<TableCounts | null> {
        if (!this.isEmptyUnderLock) return Promise.resolve(null);
        this.imported.push(snapshot);
        return Promise.resolve(countSnapshotRows(snapshot));
    }
}

class FakeFile extends CatalogSnapshotFilePort {
    reads = 0;

    constructor(private readonly snapshot: CatalogSnapshot | null) {
        super();
    }

    read(): Promise<CatalogSnapshot | null> {
        this.reads++;
        return Promise.resolve(this.snapshot);
    }

    write(): Promise<void> {
        return Promise.resolve();
    }
}

describe('SeedCatalogSnapshotUseCase', () => {
    it('пустой каталог: заливает снимок и возвращает счётчики', async () => {
        const store = new FakeStore(true);

        const result = await new SeedCatalogSnapshotUseCase(
            store,
            new FakeFile(SNAPSHOT),
        ).execute();

        expect(result).toEqual({
            status: 'seeded',
            counts: { ...emptyTableCounts(), organisation: 1 },
            hasEmbeddings: false,
        });
        expect(store.imported).toEqual([SNAPSHOT]);
    });

    it('каталог не пуст: файл не читается, ничего не пишется', async () => {
        const store = new FakeStore(false);
        const file = new FakeFile(SNAPSHOT);

        const result = await new SeedCatalogSnapshotUseCase(store, file).execute();

        expect(result).toEqual({ status: 'skipped', reason: 'catalog-not-empty' });
        expect(file.reads).toBe(0);
        expect(store.imported).toEqual([]);
    });

    it('нет файла снимка — пропуск', async () => {
        const result = await new SeedCatalogSnapshotUseCase(
            new FakeStore(true),
            new FakeFile(null),
        ).execute();

        expect(result).toEqual({ status: 'skipped', reason: 'snapshot-missing' });
    });

    it('другой инстанс успел залить каталог — пропуск', async () => {
        const result = await new SeedCatalogSnapshotUseCase(
            new FakeStore(true, false),
            new FakeFile(SNAPSHOT),
        ).execute();

        expect(result).toEqual({ status: 'skipped', reason: 'catalog-not-empty' });
    });
});
