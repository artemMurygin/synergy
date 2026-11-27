import { AggregateRoot } from '../../../shared/ddd';
import { ArgumentInvalidError } from '../../../shared/errors';
import type { CatalogName } from './catalog-name';
import { AgentArchivedError } from './errors';

export interface AgentProps {
    slug: string;
    name: string;
    /** Продукты агента; список непустой. */
    productIds: readonly string[];
    archivedAt: Date | null;
}

export interface CreateAgentInput {
    id: string;
    slug: string;
    name: string;
    productIds: readonly string[];
    now: Date;
}

export interface RestoreAgentInput extends AgentProps {
    id: string;
    createdAt: Date;
    updatedAt: Date;
}

/** Агент продукта; может принадлежать нескольким продуктам и уходить в архив. */
export class Agent extends AggregateRoot<AgentProps> {
    static create(input: CreateAgentInput): Agent {
        return new Agent({
            id: input.id,
            createdAt: input.now,
            updatedAt: input.now,
            props: {
                slug: input.slug,
                name: input.name,
                productIds: [...input.productIds],
                archivedAt: null,
            },
        });
    }

    static restore({ id, createdAt, updatedAt, ...props }: RestoreAgentInput): Agent {
        return new Agent({ id, createdAt, updatedAt, props: { ...props } });
    }

    get slug(): string {
        return this.props.slug;
    }

    get name(): string {
        return this.props.name;
    }

    get productIds(): readonly string[] {
        return this.props.productIds;
    }

    get archivedAt(): Date | null {
        return this.props.archivedAt;
    }

    /** Возвращает, изменилось ли состояние. */
    archive(now: Date): boolean {
        if (this.props.archivedAt !== null) return false;
        this.props.archivedAt = now;
        this.touch();
        return true;
    }

    /** Возвращает, изменилось ли состояние. */
    restore(): boolean {
        if (this.props.archivedAt === null) return false;
        this.props.archivedAt = null;
        this.touch();
        return true;
    }

    /** Возвращает, изменилось ли состояние; архивный агент не меняется. */
    rename(name: CatalogName): boolean {
        this.ensureActive();
        if (this.props.name === name.value) return false;
        this.props.name = name.value;
        this.touch();
        return true;
    }

    /** Заменяет набор продуктов целиком; возвращает, изменилось ли состояние. */
    replaceProducts(productIds: readonly string[]): boolean {
        this.ensureActive();
        const next = [...new Set(productIds)];
        if (next.length === 0) {
            throw new ArgumentInvalidError('Agent must belong to at least one product');
        }
        const current = new Set(this.props.productIds);
        if (next.length === current.size && next.every((id) => current.has(id))) return false;
        this.props.productIds = next;
        this.touch();
        return true;
    }

    ensureActive(): void {
        if (this.props.archivedAt !== null) throw new AgentArchivedError(this.id);
    }

    validate(): void {
        if (this.props.productIds.length === 0) {
            throw new ArgumentInvalidError('Agent must belong to at least one product');
        }
    }
}
