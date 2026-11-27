import { describe, expect, it } from 'vitest';
import { CatalogName } from './catalog-name';
import { Product } from './product';

const T0 = new Date('2026-01-01T10:00:00Z');

function newProduct(): Product {
    return Product.create({
        id: 'p-1',
        slug: 'bukhgalteriya',
        name: CatalogName.of('  Бухгалтерия '),
    });
}

describe('Product', () => {
    it('is created from id, slug and catalog name', () => {
        const product = newProduct();
        expect(product.id).toBe('p-1');
        expect(product.slug).toBe('bukhgalteriya');
        expect(product.name).toBe('Бухгалтерия');
    });

    it('restores from storage', () => {
        const product = Product.restore({ id: 'p-2', slug: 's', name: 'N', createdAt: T0 });
        expect(product.id).toBe('p-2');
        expect(product.name).toBe('N');
    });

    it('rename changes the name and keeps the slug', () => {
        const product = newProduct();
        expect(product.rename(CatalogName.of('Финансы'))).toBe(true);
        expect(product.name).toBe('Финансы');
        expect(product.slug).toBe('bukhgalteriya');
    });

    it('rename to the same name reports no change', () => {
        expect(newProduct().rename(CatalogName.of('Бухгалтерия'))).toBe(false);
    });

    it('rename to the same name in another case changes the name', () => {
        const product = newProduct();
        expect(product.rename(CatalogName.of('БУХГАЛТЕРИЯ'))).toBe(true);
        expect(product.name).toBe('БУХГАЛТЕРИЯ');
        expect(product.hasSameName(CatalogName.of('бухгалтерия').key)).toBe(true);
    });

    it('hasSameName compares by key', () => {
        const product = newProduct();
        expect(product.hasSameName('бухгалтерия')).toBe(true);
        expect(product.hasSameName('другое')).toBe(false);
    });
});
