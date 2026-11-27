import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { TransactionRunnerPort } from '../../../database/postgres/transaction-runner.port';
import { Agent } from '../domain/agent';
import type { CatalogName } from '../domain/catalog-name';
import { AgentNameTakenError, ProductNameTakenError, SlugTakenError } from '../domain/errors';
import { CatalogRepository, type CatalogKind } from '../domain/ports/catalog-repository.port';
import { Clock } from '../domain/ports/clock.port';
import { Product } from '../domain/product';
import { Slug } from '../domain/slug';

/** Сколько раз подбирать slug при гонке за него (UNIQUE по slug). */
const SLUG_ATTEMPTS = 3;

/**
 * Создание продукта и агента каталога: проверка названия, подбор свободного slug.
 * Работает внутри уже открытой транзакции вызывающего use case'а.
 */
@Injectable()
export class CatalogEntryCreator {
    constructor(
        private readonly catalog: CatalogRepository,
        private readonly transactions: TransactionRunnerPort,
        private readonly clock: Clock,
    ) {}

    async createProduct(name: CatalogName): Promise<Product> {
        if ((await this.catalog.findProductByName(name.key)) !== null) {
            throw new ProductNameTakenError();
        }
        return this.createWithFreeSlug('product', Slug.fromName(name.value, 'product'), (slug) => {
            const created = Product.create({ id: randomUUID(), slug, name });
            return this.catalog.insertProduct(created).then(() => created);
        });
    }

    async createAgent(name: CatalogName, productIds: readonly string[]): Promise<Agent> {
        if ((await this.catalog.findAgentByName(name.key)) !== null) {
            throw new AgentNameTakenError();
        }
        const now = this.clock.now();
        return this.createWithFreeSlug('agent', Slug.fromName(name.value, 'agent'), (slug) => {
            const created = Agent.create({
                id: randomUUID(),
                slug,
                name: name.value,
                productIds,
                now,
            });
            return this.catalog.insertAgent(created).then(() => created);
        });
    }

    /**
     * Подбирает свободный slug и вставляет запись во вложенной транзакции (savepoint),
     * чтобы занятый slug не ломал внешнюю транзакцию; до `SLUG_ATTEMPTS` попыток.
     */
    private async createWithFreeSlug<T>(
        kind: CatalogKind,
        base: string,
        insert: (slug: string) => Promise<T>,
    ): Promise<T> {
        for (let attempt = 1; ; attempt += 1) {
            const slug = await this.catalog.nextFreeSlug(kind, base);
            try {
                return await this.transactions.savepoint(() => insert(slug));
            } catch (error: unknown) {
                if (!(error instanceof SlugTakenError) || attempt >= SLUG_ATTEMPTS) throw error;
            }
        }
    }
}
