import type { Product } from '../domain/product';

/** Представление продукта для API. */
export interface ProductView {
    id: string;
    slug: string;
    name: string;
}

export function toProductView(product: Product): ProductView {
    return { id: product.id, slug: product.slug, name: product.name };
}
