import type { BrandCatalog } from '../brand/brand-catalog';

/** Чтение каталога бренда (`brand.json`, ресурсы, шрифты) с проверкой полноты. */
export abstract class BrandCatalogReaderPort {
    abstract read(): Promise<BrandCatalog>;
}
