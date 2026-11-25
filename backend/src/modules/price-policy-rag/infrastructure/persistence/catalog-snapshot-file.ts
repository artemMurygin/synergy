import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';
import { catalogSnapshotSchema, type CatalogSnapshot } from '../../domain/catalog-snapshot';
import { CatalogSnapshotFilePort } from '../../domain/ports/catalog-snapshot-store.port';

const gunzipAsync = promisify(gunzip);
const gzipAsync = promisify(gzip);
const GZIP_LEVEL = 9;

export const DEFAULT_CATALOG_SNAPSHOT_PATH = resolve(
    __dirname,
    '../../../../..',
    'db/seeds/catalog-snapshot.json.gz',
);

function isMissingFile(error: unknown): boolean {
    return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

/** Снимок каталога в gzip-JSON; при чтении проверяется схемой. */
export class CatalogSnapshotFile extends CatalogSnapshotFilePort {
    constructor(readonly path: string = DEFAULT_CATALOG_SNAPSHOT_PATH) {
        super();
    }

    async read(): Promise<CatalogSnapshot | null> {
        let compressed: Buffer;
        try {
            compressed = await readFile(this.path);
        } catch (error: unknown) {
            if (isMissingFile(error)) return null;
            throw error;
        }
        const parsed: unknown = JSON.parse((await gunzipAsync(compressed)).toString('utf8'));
        return catalogSnapshotSchema.parse(parsed);
    }

    async write(snapshot: CatalogSnapshot): Promise<void> {
        const compressed = await gzipAsync(Buffer.from(JSON.stringify(snapshot), 'utf8'), {
            level: GZIP_LEVEL,
        });
        await mkdir(dirname(this.path), { recursive: true });
        const partialPath = `${this.path}.partial`;
        await writeFile(partialPath, compressed);
        await rename(partialPath, this.path);
    }
}
