import { access, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { type BrandCatalog } from '../../domain/brand/brand-catalog';
import { parseBrandManifest } from './brand-manifest.schema';
import { BrandCatalogInvalidError } from '../../domain/errors';
import { BrandCatalogReaderPort } from '../../domain/ports/brand-catalog-reader.port';

async function assertExists(path: string, label: string): Promise<void> {
    try {
        await access(path);
    } catch {
        throw new BrandCatalogInvalidError(`каталог бренда: нет файла ${label} (${path})`);
    }
}

/** Читает `<brandRoot>/brand.json` и проверяет наличие ресурсов и файлов шрифтов. */
export class FileBrandCatalogReader extends BrandCatalogReaderPort {
    constructor(private readonly brandRoot: string) {
        super();
    }

    async read(): Promise<BrandCatalog> {
        const manifest = join(this.brandRoot, 'brand.json');
        let raw: unknown;
        try {
            raw = JSON.parse(await readFile(manifest, 'utf8'));
        } catch (error) {
            throw new BrandCatalogInvalidError(
                `каталог бренда: не удалось прочитать brand.json (${manifest})`,
                error instanceof Error ? error : undefined,
            );
        }
        const catalog = parseBrandManifest(this.brandRoot, raw);
        for (const [name, value] of Object.entries(catalog.assets)) {
            if (typeof value === 'string') await assertExists(value, `assets.${name}`);
        }
        for (const files of Object.values(catalog.fonts.files)) {
            for (const file of files) await assertExists(join(this.brandRoot, 'fonts', file), file);
        }
        return catalog;
    }
}
