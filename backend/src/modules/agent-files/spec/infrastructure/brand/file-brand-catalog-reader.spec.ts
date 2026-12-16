import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { BrandCatalogInvalidError } from '../../../domain/errors';
import { FileBrandCatalogReader } from '../../../infrastructure/brand/file-brand-catalog-reader';

const REAL = join(process.cwd(), 'brand');
const dirs: string[] = [];

async function copyBrand(): Promise<string> {
    const dir = await mkdtemp(join(tmpdir(), 'brand-test-'));
    dirs.push(dir);
    await cp(REAL, dir, { recursive: true });
    return dir;
}

async function withFonts(dir: string): Promise<void> {
    await mkdir(join(dir, 'fonts'), { recursive: true });
    for (const family of ['Onest', 'Raleway']) {
        for (const w of ['Regular', 'Medium', 'SemiBold', 'Bold']) {
            await writeFile(join(dir, 'fonts', `${family}-${w}.ttf`), 'x');
        }
    }
}

afterEach(async () => {
    await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

describe('FileBrandCatalogReader', () => {
    it('reads the real brand directory with fonts', async () => {
        const catalog = await new FileBrandCatalogReader(REAL).read();

        expect(catalog.assets.logo).toBe(join(REAL, 'assets/logo.png'));
    });

    it('reads a complete directory', async () => {
        const dir = await copyBrand();
        await withFonts(dir);

        const catalog = await new FileBrandCatalogReader(dir).read();

        expect(catalog.assets.logo).toBe(join(dir, 'assets/logo.png'));
    });

    it('fails with the missing font file name', async () => {
        const dir = await copyBrand();
        await withFonts(dir);
        await rm(join(dir, 'fonts', 'Raleway-Bold.ttf'));

        await expect(new FileBrandCatalogReader(dir).read()).rejects.toThrow(/Raleway-Bold\.ttf/);
    });

    it('fails with the missing asset', async () => {
        const dir = await copyBrand();
        await withFonts(dir);
        await rm(join(dir, 'assets', 'logo.png'));

        await expect(new FileBrandCatalogReader(dir).read()).rejects.toThrow(/logo\.png/);
    });

    it('fails when brand.json is absent', async () => {
        const dir = await mkdtemp(join(tmpdir(), 'brand-empty-'));
        dirs.push(dir);

        await expect(new FileBrandCatalogReader(dir).read()).rejects.toThrow(
            BrandCatalogInvalidError,
        );
    });
});
