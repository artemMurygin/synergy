import { describe, expect, it } from 'vitest';
import { ArgumentInvalidError } from '../../../shared/errors';
import {
    AgentArchivedError,
    AgentNameTakenError,
    AgentNotFoundError,
    ProductNameTakenError,
    ProductNotFoundError,
    SkillArchivedError,
    SkillNotFoundError,
} from '../domain/errors';
import type { Agent } from '../domain/agent';
import type { Product } from '../domain/product';
import { Skill } from '../domain/skill';
import { SkillName } from '../domain/skill-name';
import { CatalogEntryCreator } from './catalog-entry-creator';
import { CreateAgentUseCase } from './create-agent.use-case';
import { CreateProductUseCase } from './create-product.use-case';
import { createPortalFixture, type PortalFixture } from './test-doubles';
import { UpdateAgentUseCase } from './update-agent.use-case';
import { UpdateProductUseCase } from './update-product.use-case';
import { UpdateSkillUseCase } from './update-skill.use-case';

interface Setup extends PortalFixture {
    product: Product;
    other: Product;
    agent: Agent;
    createProduct: CreateProductUseCase;
    updateProduct: UpdateProductUseCase;
    createAgent: CreateAgentUseCase;
    updateAgent: UpdateAgentUseCase;
    updateSkill: UpdateSkillUseCase;
}

function setup(): Setup {
    const fx = createPortalFixture();
    const creator = new CatalogEntryCreator(fx.catalog, fx.transactions, fx.clock);
    const product = fx.catalog.addProduct('cc', 'Control Center');
    const other = fx.catalog.addProduct('mh', 'Manager Helper');
    const agent = fx.catalog.addAgent('cc', 'tasks', 'Задачи');
    return {
        ...fx,
        product,
        other,
        agent,
        createProduct: new CreateProductUseCase(creator, fx.transactions),
        updateProduct: new UpdateProductUseCase(fx.catalog, fx.transactions),
        createAgent: new CreateAgentUseCase(fx.catalog, creator, fx.transactions),
        updateAgent: new UpdateAgentUseCase(fx.catalog, fx.transactions),
        updateSkill: new UpdateSkillUseCase(fx.skills, fx.catalog, fx.skillQuery, fx.transactions),
    };
}

describe('CreateProductUseCase', () => {
    it('создаёт продукт и возвращает ProductView', async () => {
        const { createProduct } = setup();

        const view = await createProduct.execute({ name: ' Портал ' });

        expect(view).toMatchObject({ slug: 'portal', name: 'Портал' });
        expect(view.id).not.toBe('');
    });

    it('пустое название -> ArgumentInvalidError', async () => {
        const { createProduct } = setup();
        await expect(createProduct.execute({ name: '   ' })).rejects.toBeInstanceOf(
            ArgumentInvalidError,
        );
    });

    it('занятое название -> ProductNameTakenError', async () => {
        const { createProduct } = setup();
        await expect(createProduct.execute({ name: 'control center' })).rejects.toBeInstanceOf(
            ProductNameTakenError,
        );
    });
});

describe('UpdateProductUseCase', () => {
    it('переименовывает, slug не меняется', async () => {
        const { updateProduct, product } = setup();

        const view = await updateProduct.execute({ productId: product.id, name: 'CC 2' });

        expect(view).toEqual({ id: product.id, slug: 'cc', name: 'CC 2' });
    });

    it('неизвестный продукт -> ProductNotFoundError', async () => {
        const { updateProduct } = setup();
        await expect(updateProduct.execute({ productId: 'x', name: 'A' })).rejects.toBeInstanceOf(
            ProductNotFoundError,
        );
    });

    it('чужое название -> ProductNameTakenError', async () => {
        const { updateProduct, product } = setup();
        await expect(
            updateProduct.execute({ productId: product.id, name: 'MANAGER helper' }),
        ).rejects.toBeInstanceOf(ProductNameTakenError);
    });

    it('своё название в другом регистре допустимо', async () => {
        const { updateProduct, product } = setup();

        const view = await updateProduct.execute({ productId: product.id, name: 'CONTROL CENTER' });

        expect(view.name).toBe('CONTROL CENTER');
    });
});

describe('CreateAgentUseCase', () => {
    it('создаёт неархивного агента без навыков', async () => {
        const { createAgent, product, other, skills } = setup();

        const view = await createAgent.execute({
            name: 'Встречи',
            productIds: [product.id, other.id, product.id],
        });

        expect(view).toMatchObject({ slug: 'vstrechi', name: 'Встречи', archivedAt: null });
        expect(view.products.map((p) => p.slug)).toEqual(['cc', 'mh']);
        expect(skills.byId.size).toBe(0);
    });

    it('пустой набор продуктов -> ArgumentInvalidError', async () => {
        const { createAgent } = setup();
        await expect(createAgent.execute({ name: 'A', productIds: [] })).rejects.toBeInstanceOf(
            ArgumentInvalidError,
        );
    });

    it('неизвестный продукт -> ProductNotFoundError', async () => {
        const { createAgent } = setup();
        await expect(createAgent.execute({ name: 'A', productIds: ['x'] })).rejects.toBeInstanceOf(
            ProductNotFoundError,
        );
    });

    it('занятое название -> AgentNameTakenError', async () => {
        const { createAgent, product } = setup();
        await expect(
            createAgent.execute({ name: 'задачи', productIds: [product.id] }),
        ).rejects.toBeInstanceOf(AgentNameTakenError);
    });
});

describe('UpdateAgentUseCase', () => {
    it('без полей -> ArgumentInvalidError', async () => {
        const { updateAgent, agent } = setup();
        await expect(updateAgent.execute({ agentId: agent.id })).rejects.toBeInstanceOf(
            ArgumentInvalidError,
        );
    });

    it('неизвестный агент -> AgentNotFoundError', async () => {
        const { updateAgent } = setup();
        await expect(updateAgent.execute({ agentId: 'x', name: 'A' })).rejects.toBeInstanceOf(
            AgentNotFoundError,
        );
    });

    it('архивный агент -> AgentArchivedError', async () => {
        const { updateAgent, agent, clock } = setup();
        agent.archive(clock.now());
        await expect(updateAgent.execute({ agentId: agent.id, name: 'A' })).rejects.toBeInstanceOf(
            AgentArchivedError,
        );
    });

    it('заменяет набор продуктов целиком и переименовывает; archivedAt и навыки не меняются', async () => {
        const { updateAgent, agent, other, skills } = setup();
        const skill = Skill.create({
            id: 's1',
            agentId: agent.id,
            name: SkillName.of('Навык'),
            now: new Date('2026-01-01T00:00:00Z'),
        });
        await skills.save(skill);

        const view = await updateAgent.execute({
            agentId: agent.id,
            name: 'Новое имя',
            productIds: [other.id],
        });

        expect(view.name).toBe('Новое имя');
        expect(view.slug).toBe('tasks');
        expect(view.products.map((p) => p.id)).toEqual([other.id]);
        expect(view.archivedAt).toBeNull();
        expect(skills.byId.get('s1')).toBe(skill);
    });

    it('занятое чужое название -> AgentNameTakenError; своё в другом регистре допустимо', async () => {
        const { updateAgent, agent, catalog } = setup();
        const second = catalog.addAgent('cc', 'meetings', 'Встречи');

        await expect(
            updateAgent.execute({ agentId: second.id, name: 'ЗАДАЧИ' }),
        ).rejects.toBeInstanceOf(AgentNameTakenError);
        const view = await updateAgent.execute({ agentId: agent.id, name: 'ЗАДАЧИ' });
        expect(view.name).toBe('ЗАДАЧИ');
    });

    it('неизвестный продукт в наборе -> ProductNotFoundError', async () => {
        const { updateAgent, agent } = setup();
        await expect(
            updateAgent.execute({ agentId: agent.id, productIds: ['x'] }),
        ).rejects.toBeInstanceOf(ProductNotFoundError);
    });
});

describe('UpdateSkillUseCase', () => {
    async function withSkill(): Promise<Setup & { skill: Skill }> {
        const ctx = setup();
        const skill = Skill.create({
            id: 's1',
            agentId: ctx.agent.id,
            name: SkillName.of('Навык'),
            description: 'Описание',
            now: new Date('2026-01-01T00:00:00Z'),
        });
        await ctx.skills.save(skill);
        return { ...ctx, skill };
    }

    it('без полей -> ArgumentInvalidError', async () => {
        const { updateSkill, skill } = await withSkill();
        await expect(updateSkill.execute({ skillId: skill.id })).rejects.toBeInstanceOf(
            ArgumentInvalidError,
        );
    });

    it('неизвестный навык -> SkillNotFoundError', async () => {
        const { updateSkill } = await withSkill();
        await expect(updateSkill.execute({ skillId: 'x', name: 'A' })).rejects.toBeInstanceOf(
            SkillNotFoundError,
        );
    });

    it('архивный навык -> SkillArchivedError', async () => {
        const { updateSkill, skill, clock } = await withSkill();
        skill.archive(clock.now());
        await expect(updateSkill.execute({ skillId: skill.id, name: 'A' })).rejects.toBeInstanceOf(
            SkillArchivedError,
        );
    });

    it('архивный агент -> AgentArchivedError', async () => {
        const { updateSkill, skill, agent, clock } = await withSkill();
        agent.archive(clock.now());
        await expect(updateSkill.execute({ skillId: skill.id, name: 'A' })).rejects.toBeInstanceOf(
            AgentArchivedError,
        );
    });

    it('меняет название и описание; статус и launchedAt не меняются', async () => {
        const { updateSkill, skill, skills } = await withSkill();

        const view = await updateSkill.execute({
            skillId: skill.id,
            name: 'Новое',
            description: 'Другое',
        });

        expect(view).toMatchObject({
            name: 'Новое',
            description: 'Другое',
            status: 'planned',
            launchedAt: null,
        });
        expect(view.nextStatuses.length).toBeGreaterThan(0);
        expect(skills.detailsSaved).toHaveLength(1);
    });
});
