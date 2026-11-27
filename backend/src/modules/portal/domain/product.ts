import { Entity } from '../../../shared/ddd';
import type { CatalogName } from './catalog-name';

export interface ProductProps {
    slug: string;
    name: string;
}

export interface CreateProductInput {
    id: string;
    slug: string;
    name: CatalogName;
}

export interface RestoreProductInput extends ProductProps {
    id: string;
    createdAt?: Date;
    updatedAt?: Date;
}

/** Продукт каталога. */
export class Product extends Entity<ProductProps> {
    static create(input: CreateProductInput): Product {
        return new Product({
            id: input.id,
            props: { slug: input.slug, name: input.name.value },
        });
    }

    static restore({ id, createdAt, updatedAt, ...props }: RestoreProductInput): Product {
        return new Product({ id, createdAt, updatedAt, props: { ...props } });
    }

    get slug(): string {
        return this.props.slug;
    }

    get name(): string {
        return this.props.name;
    }

    /** Возвращает, изменилось ли состояние; `slug` не меняется. */
    rename(name: CatalogName): boolean {
        if (this.props.name === name.value) return false;
        this.props.name = name.value;
        this.touch();
        return true;
    }

    /** `key` — ключ сравнения `CatalogName.key` (lower + trim). */
    hasSameName(key: string): boolean {
        return this.props.name.trim().toLowerCase() === key;
    }

    validate(): void {
        // Инварианты обеспечивает CatalogName.
    }
}
