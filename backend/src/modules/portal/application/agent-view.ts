import type { Agent } from '../domain/agent';
import type { Product } from '../domain/product';

export interface ProductView {
    id: string;
    slug: string;
    name: string;
}

export function toProductView(product: Product): ProductView {
    return { id: product.id, slug: product.slug, name: product.name };
}

/** Представление агента для API: продукты (по slug) и архивная отметка. */
export interface AgentView {
    id: string;
    slug: string;
    name: string;
    products: ProductView[];
    archivedAt: Date | null;
}

export function toAgentView(agent: Agent, products: readonly Product[]): AgentView {
    return {
        id: agent.id,
        slug: agent.slug,
        name: agent.name,
        products: products.map(toProductView),
        archivedAt: agent.archivedAt,
    };
}
