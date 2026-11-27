import { describe, expect, it, vi } from 'vitest';
import { CatalogName } from '../domain/catalog-name';
import { AgentNameTakenError, ProductNameTakenError, SlugTakenError } from '../domain/errors';
import { CatalogEntryCreator } from './catalog-entry-creator';
import { createPortalFixture, type PortalFixture } from './test-doubles';

function setup(): PortalFixture & { creator: CatalogEntryCreator } {
    const fx = createPortalFixture();
    const creator = new CatalogEntryCreator(fx.catalog, fx.transactions, fx.clock);
    return { ...fx, creator };
}

describe('CatalogEntryCreator', () => {
    it('createProduct создаёт продукт со slug из названия', async () => {
        const { creator, catalog, transactions } = setup();

        const product = await transactions.run(() =>
            creator.createProduct(CatalogName.of('Контроль Центр')),
        );

        expect(product.slug).toBe('kontrol-tsentr');
        expect(product.name).toBe('Контроль Центр');
        expect(catalog.products.get(product.slug)).toBe(product);
    });

    it('createProduct: занятое название (регистр не важен) -> ProductNameTakenError', async () => {
        const { creator, catalog, transactions } = setup();
        catalog.addProduct('cc', 'Control Center');

        await expect(
            transactions.run(() => creator.createProduct(CatalogName.of('  control CENTER '))),
        ).rejects.toBeInstanceOf(ProductNameTakenError);
    });

    it('createProduct: занятый slug -> суффикс -2', async () => {
        const { creator, catalog, transactions } = setup();
        catalog.addProduct('portal', 'Другое имя');

        const product = await transactions.run(() =>
            creator.createProduct(CatalogName.of('Portal')),
        );

        expect(product.slug).toBe('portal-2');
    });

    it('createAgent создаёт неархивного агента с продуктами', async () => {
        const { creator, catalog, transactions } = setup();
        const product = catalog.addProduct('cc', 'CC');

        const agent = await transactions.run(() =>
            creator.createAgent(CatalogName.of('Задачи'), [product.id]),
        );

        expect(agent.slug).toBe('zadachi');
        expect(agent.productIds).toEqual([product.id]);
        expect(agent.archivedAt).toBeNull();
        expect(catalog.agents.get(agent.id)).toBe(agent);
    });

    it('createAgent: занятое название, в т.ч. архивного агента -> AgentNameTakenError', async () => {
        const { creator, catalog, transactions, clock } = setup();
        const product = catalog.addProduct('cc', 'CC');
        catalog.addAgent('cc', 'tasks', 'Задачи').archive(clock.now());

        await expect(
            transactions.run(() => creator.createAgent(CatalogName.of('ЗАДАЧИ'), [product.id])),
        ).rejects.toBeInstanceOf(AgentNameTakenError);
    });

    it('createAgent повторяет попытку при SlugTakenError (гонка за slug)', async () => {
        const { creator, catalog, transactions } = setup();
        const product = catalog.addProduct('cc', 'CC');
        const insert = catalog.insertAgent.bind(catalog);
        const spy = vi
            .spyOn(catalog, 'insertAgent')
            .mockRejectedValueOnce(new SlugTakenError())
            .mockImplementation(insert);

        const agent = await transactions.run(() =>
            creator.createAgent(CatalogName.of('Задачи'), [product.id]),
        );

        expect(spy).toHaveBeenCalledTimes(2);
        expect(agent.slug).toBe('zadachi');
    });

    it('SlugTakenError после трёх попыток пробрасывается', async () => {
        const { creator, catalog, transactions } = setup();
        const product = catalog.addProduct('cc', 'CC');
        vi.spyOn(catalog, 'insertAgent').mockRejectedValue(new SlugTakenError());

        await expect(
            transactions.run(() => creator.createAgent(CatalogName.of('Задачи'), [product.id])),
        ).rejects.toBeInstanceOf(SlugTakenError);
    });
});
