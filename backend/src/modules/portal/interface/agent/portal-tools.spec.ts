import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentRunContext } from '../../../../shared/agent-capability';
import { ArchiveAgentUseCase } from '../../application/archive-agent.use-case';
import { ArchiveSkillUseCase } from '../../application/archive-skill.use-case';
import { CatalogEntryCreator } from '../../application/catalog-entry-creator';
import { ChangeSkillStatusUseCase } from '../../application/change-skill-status.use-case';
import { CreateAgentUseCase } from '../../application/create-agent.use-case';
import { CreateProductUseCase } from '../../application/create-product.use-case';
import { CreateSkillUseCase } from '../../application/create-skill.use-case';
import { GetAgentGuideUseCase } from '../../application/get-agent-guide.use-case';
import { GetArchiveUseCase } from '../../application/get-archive.use-case';
import { GetCatalogUseCase } from '../../application/get-catalog.use-case';
import { GetRequestUseCase } from '../../application/get-request.use-case';
import { ListMyRequestsUseCase } from '../../application/list-my-requests.use-case';
import { SaveAgentGuideUseCase } from '../../application/save-agent-guide.use-case';
import { SetProductDepartmentsUseCase } from '../../application/set-product-departments.use-case';
import { SubmitRequestUseCase } from '../../application/submit-request.use-case';
import {
    FakePortalActorRoles,
    InMemoryCatalogQuery,
    createPortalFixture,
    type PortalFixture,
} from '../../application/test-doubles';
import { UpdateAgentUseCase } from '../../application/update-agent.use-case';
import { UpdateProductUseCase } from '../../application/update-product.use-case';
import { UpdateSkillUseCase } from '../../application/update-skill.use-case';
import type { Agent } from '../../domain/agent';
import type { Product } from '../../domain/product';
import { Skill } from '../../domain/skill';
import { SkillName } from '../../domain/skill-name';
import { createPortalTools } from './portal-tools';

const REQUEST_ARGS = {
    title: 'Сверка актов',
    currentProcess: 'Сверяем вручную',
    desiredOutcome: 'Автоматическая сверка',
    dataSources: 'Excel',
    companyBenefit: 'Экономия времени',
    priorUsage: { used: false },
    frequency: { count: 3, period: 'week' },
    minutesPerRun: 30,
    peopleCount: 2,
};

interface Setup {
    fx: PortalFixture;
    roles: FakePortalActorRoles;
    logger: { error: ReturnType<typeof vi.fn> };
    product: Product;
    agent: Agent;
    launched: Skill;
    planned: Skill;
    tools: ReturnType<typeof createPortalTools>;
    as: (userId: string) => ReturnType<typeof createPortalTools>;
}

async function addSkill(
    fx: PortalFixture,
    agent: Agent,
    id: string,
    name: string,
    path: readonly ('in_dev' | 'testing' | 'launched')[],
): Promise<Skill> {
    const skill = Skill.create({
        id,
        agentId: agent.id,
        name: SkillName.of(name),
        description: `Описание ${name}`,
        now: fx.clock.now(),
    });
    for (const status of path) skill.changeStatus(status, fx.clock.now());
    await fx.skills.save(skill);
    return skill;
}

async function setup(): Promise<Setup> {
    const fx = createPortalFixture();
    const product = fx.catalog.addProduct('cc', 'Control Center');
    const agent = fx.catalog.addAgent('cc', 'tasks', 'Задачи');
    const launched = await addSkill(fx, agent, 's-launched', 'Постановка задач', [
        'in_dev',
        'testing',
        'launched',
    ]);
    const planned = await addSkill(fx, agent, 's-planned', 'Сводка встречи', []);
    fx.departments.departments.set('d1', 'Бухгалтерия');
    const catalogQuery = new InMemoryCatalogQuery(fx.skills, fx.catalog);
    const creator = new CatalogEntryCreator(fx.catalog, fx.transactions, fx.clock);
    const roles = new FakePortalActorRoles([]);
    const logger = { error: vi.fn() };
    const deps = {
        roles,
        logger,
        departments: fx.departments,
        getCatalog: new GetCatalogUseCase(catalogQuery),
        getAgentGuide: new GetAgentGuideUseCase(fx.catalog, fx.guideQuery),
        getArchive: new GetArchiveUseCase(catalogQuery),
        submitRequest: new SubmitRequestUseCase(
            fx.requests,
            fx.requestQuery,
            fx.attachmentFiles,
            fx.transactions,
            fx.clock,
        ),
        listMyRequests: new ListMyRequestsUseCase(fx.requestQuery),
        getRequest: new GetRequestUseCase(fx.requestQuery),
        createProduct: new CreateProductUseCase(creator, fx.transactions),
        updateProduct: new UpdateProductUseCase(fx.catalog, fx.transactions),
        setProductDepartments: new SetProductDepartmentsUseCase(
            fx.productAccess,
            fx.departments,
            fx.transactions,
        ),
        createAgent: new CreateAgentUseCase(fx.catalog, creator, fx.transactions),
        updateAgent: new UpdateAgentUseCase(fx.catalog, fx.transactions),
        archiveAgent: new ArchiveAgentUseCase(fx.catalog, fx.clock, fx.transactions),
        createSkill: new CreateSkillUseCase(
            fx.skills,
            fx.catalog,
            fx.skillQuery,
            fx.clock,
            fx.transactions,
        ),
        updateSkill: new UpdateSkillUseCase(fx.skills, fx.catalog, fx.skillQuery, fx.transactions),
        changeSkillStatus: new ChangeSkillStatusUseCase(
            fx.skills,
            fx.catalog,
            fx.requests,
            fx.skillQuery,
            fx.clock,
            fx.transactions,
            fx.events,
        ),
        archiveSkill: new ArchiveSkillUseCase(
            fx.skills,
            fx.catalog,
            fx.skillQuery,
            fx.clock,
            fx.transactions,
        ),
        saveAgentGuide: new SaveAgentGuideUseCase(
            fx.catalog,
            fx.guides,
            fx.guideQuery,
            fx.clock,
            fx.transactions,
        ),
    };
    const as = (userId: string): ReturnType<typeof createPortalTools> =>
        createPortalTools(deps, AgentRunContext.create({ userId, threadId: 't-1' }));
    return { fx, roles, logger, product, agent, launched, planned, tools: as('u1'), as };
}

async function call(
    tools: ReturnType<typeof createPortalTools>,
    name: keyof ReturnType<typeof createPortalTools>,
    input: Record<string, unknown> = {},
): Promise<Record<string, unknown>> {
    const target = tools[name];
    const raw: unknown = await Promise.resolve(
        Reflect.apply(target.invoke.bind(target), target, [input]),
    );
    expect(typeof raw).toBe('string');
    const parsed: unknown = JSON.parse(String(raw));
    return typeof parsed === 'object' && parsed !== null
        ? Object.fromEntries(Object.entries(parsed))
        : {};
}

function only<T>(items: Iterable<T>): T {
    const [first, ...rest] = [...items];
    if (first === undefined || rest.length > 0) throw new Error('expected exactly one item');
    return first;
}

let s: Setup;

beforeEach(async () => {
    s = await setup();
});

describe('createPortalTools: каркас и права', () => {
    it('отказ по роли: use case не вызывается, текст про администраторов', async () => {
        s.roles.roles = ['developer'];

        const result = await call(s.tools, 'create_product', { name: 'Портал' });

        expect(String(result.error)).toContain('доступно только администраторам');
        expect(s.fx.catalog.products.size).toBe(1);
    });

    it('сотрудник без ролей не создаёт агента: текст про разработчиков', async () => {
        const result = await call(s.tools, 'create_agent', {
            name: 'Новый',
            productIds: [s.product.id],
        });

        expect(String(result.error)).toContain('доступно только разработчикам');
        expect(s.fx.catalog.agents.size).toBe(1);
    });

    it('роль, снятая между вызовами, даёт отказ на следующем вызове', async () => {
        s.roles.roles = ['developer'];
        const first = await call(s.tools, 'create_skill', {
            agentId: s.agent.id,
            name: 'Первый',
            description: 'Описание',
        });
        expect(first.error).toBeUndefined();

        s.roles.roles = [];
        const second = await call(s.tools, 'create_skill', {
            agentId: s.agent.id,
            name: 'Второй',
            description: 'Описание',
        });

        expect(String(second.error)).toContain('доступно только разработчикам');
        expect(s.fx.skills.byId.size).toBe(3);
    });

    it('неожиданная ошибка: общий текст, лог со стеком, userId и имя инструмента', async () => {
        const boom = new Error('db down');
        s.roles.systemRoles = (): Promise<never> => Promise.reject(boom);

        const result = await call(s.tools, 'get_catalog');

        expect(String(result.error)).toContain('Не удалось выполнить');
        expect(JSON.stringify(result)).not.toContain('db down');
        expect(s.logger.error).toHaveBeenCalledTimes(1);
        const fields: unknown = s.logger.error.mock.calls[0]?.[0];
        expect(fields).toMatchObject({ err: boom, userId: 'u1', tool: 'get_catalog' });
    });

    it('тексты заявки не попадают в лог', async () => {
        s.fx.requests.save = (): Promise<never> => Promise.reject(new Error('insert failed'));

        await call(s.tools, 'submit_request', REQUEST_ARGS);

        expect(JSON.stringify(s.logger.error.mock.calls)).not.toContain('Сверяем вручную');
    });

    it('в наборе нет инструментов удаления и разбора заявок', () => {
        const names = Object.keys(s.tools);

        expect(names).toHaveLength(20);
        for (const name of names) {
            expect(name).not.toMatch(/delete|remove|accept|reject|take|bug|comment|attach/);
        }
    });
});

describe('инструменты чтения', () => {
    it('get_catalog: продукты, агенты, навыки со статусами и id', async () => {
        const result = await call(s.tools, 'get_catalog');

        const text = JSON.stringify(result);
        expect(text).toContain('Control Center');
        expect(text).toContain('Постановка задач');
        expect(text).toContain('Сводка встречи');
        expect(text).toContain('launched');
        expect(text).toContain(s.agent.id);
        expect(text).toContain(s.launched.id);
    });

    it('get_catalog onlyLaunched: только запущенные навыки, архивный агент не виден', async () => {
        const archived = s.fx.catalog.addAgent('cc', 'old', 'Старый');
        await addSkill(s.fx, archived, 's-old', 'Старый навык', ['in_dev', 'testing', 'launched']);
        archived.archive(s.fx.clock.now());
        await s.fx.catalog.saveAgent(archived);

        const result = await call(s.tools, 'get_catalog', { onlyLaunched: true });

        const text = JSON.stringify(result);
        expect(text).toContain('Постановка задач');
        expect(text).not.toContain('Сводка встречи');
        expect(text).not.toContain('Старый');
    });

    it('get_agent_guide: пустая и сохранённая инструкция', async () => {
        const empty = await call(s.tools, 'get_agent_guide', { agentId: s.agent.id });
        expect(empty.error).toBeUndefined();
        expect(JSON.stringify(empty)).toContain('null');

        s.roles.roles = ['developer'];
        await call(s.tools, 'save_agent_guide', {
            agentId: s.agent.id,
            body: '# Как пользоваться',
        });
        const saved = await call(s.tools, 'get_agent_guide', { agentId: s.agent.id });
        expect(JSON.stringify(saved)).toContain('# Как пользоваться');
    });

    it('get_agent_guide: неизвестный агент -> текст «Агент не найден»', async () => {
        const result = await call(s.tools, 'get_agent_guide', { agentId: 'nope' });
        expect(String(result.error)).toContain('Агент не найден');
    });

    it('get_archive: сотруднику отказ, developer видит архив', async () => {
        const denied = await call(s.tools, 'get_archive');
        expect(String(denied.error)).toContain('доступно только разработчикам');

        s.roles.roles = ['developer'];
        const allowed = await call(s.tools, 'get_archive');
        expect(allowed.error).toBeUndefined();
    });

    it('list_departments: admin видит отделы, остальным отказ', async () => {
        const denied = await call(s.tools, 'list_departments');
        expect(String(denied.error)).toContain('доступно только администраторам');

        s.roles.roles = ['admin'];
        const allowed = await call(s.tools, 'list_departments');
        expect(JSON.stringify(allowed)).toContain('Бухгалтерия');
    });
});

describe('инструменты заявок', () => {
    it('submit_request: автор = ctx.userId, статус «Новая», без вложений', async () => {
        const result = await call(s.tools, 'submit_request', REQUEST_ARGS);

        expect(result.error).toBeUndefined();
        expect(JSON.stringify(result)).toContain('Сверка актов');
        const saved = only(s.fx.requests.byId.values());
        expect(saved.authorId).toBe('u1');
        expect(saved.attachments.fileIds).toEqual([]);
    });

    it('submit_request: частота 0 -> текст с названием поля, заявка не создана', async () => {
        const result = await call(s.tools, 'submit_request', {
            ...REQUEST_ARGS,
            frequency: { count: 0, period: 'week' },
        });

        expect(String(result.error)).toContain('frequency');
        expect(s.fx.requests.byId.size).toBe(0);
    });

    it('submit_request: пустое название называет поле title', async () => {
        const result = await call(s.tools, 'submit_request', { ...REQUEST_ARGS, title: '  ' });

        expect(String(result.error)).toContain('title');
        expect(s.fx.requests.byId.size).toBe(0);
    });

    it('list_my_requests: только свои заявки', async () => {
        await call(s.as('other'), 'submit_request', { ...REQUEST_ARGS, title: 'Чужая' });
        await call(s.tools, 'submit_request', REQUEST_ARGS);

        const result = await call(s.tools, 'list_my_requests');

        const text = JSON.stringify(result);
        expect(text).toContain('Сверка актов');
        expect(text).not.toContain('Чужая');
    });

    it('get_request: своя заявка', async () => {
        await call(s.tools, 'submit_request', REQUEST_ARGS);
        const id = only(s.fx.requests.byId.values()).id;

        const result = await call(s.tools, 'get_request', { requestId: id });

        expect(JSON.stringify(result)).toContain('Сверка актов');
    });

    it('get_request: чужая заявка отвечается как не найденная, даже для developer', async () => {
        await call(s.as('other'), 'submit_request', REQUEST_ARGS);
        const foreign = only(s.fx.requests.byId.values());
        s.roles.roles = ['developer'];

        const result = await call(s.tools, 'get_request', { requestId: foreign.id });

        expect(String(result.error)).toContain('не нашёл');
        expect(JSON.stringify(result)).not.toContain('Сверка актов');
    });

    it('get_request: отклонённая заявка отдаёт причину, принятая - навык', async () => {
        await call(s.tools, 'submit_request', REQUEST_ARGS);
        const stored = only(s.fx.requests.byId.values());
        const view = await s.fx.requestQuery.findView(stored.id);
        expect(view?.rejectReason).toBeNull();

        const spy = vi.spyOn(s.fx.requestQuery, 'findView');
        const base = view;
        if (base === null) throw new Error('no view');
        spy.mockResolvedValueOnce({
            ...base,
            status: { code: 'rejected', label: 'Отклонена' },
            rejectReason: 'Дубликат',
        });
        const rejected = await call(s.tools, 'get_request', { requestId: stored.id });
        expect(JSON.stringify(rejected)).toContain('Дубликат');

        spy.mockResolvedValueOnce({
            ...base,
            status: { code: 'planned', label: 'Запланирован' },
            skill: { id: 's1', name: 'Сверка', description: 'Описание навыка' },
        });
        const accepted = await call(s.tools, 'get_request', { requestId: stored.id });
        expect(JSON.stringify(accepted)).toContain('Описание навыка');
    });
});

describe('мутирующие инструменты', () => {
    it('admin: create_product, update_product, set_product_departments', async () => {
        s.roles.roles = ['admin'];

        const created = await call(s.tools, 'create_product', { name: 'Портал' });
        expect(JSON.stringify(created)).toContain('Портал');
        const id = only([...s.fx.catalog.products.values()].filter((p) => p.name === 'Портал')).id;

        const renamed = await call(s.tools, 'update_product', { productId: id, name: 'Портал 2' });
        expect(JSON.stringify(renamed)).toContain('Портал 2');

        const departments = await call(s.tools, 'set_product_departments', {
            productId: id,
            departmentIds: ['d1'],
        });
        expect(JSON.stringify(departments)).toContain('Бухгалтерия');
    });

    it('developer: цикл агента и навыка', async () => {
        s.roles.roles = ['developer'];

        const agent = await call(s.tools, 'create_agent', {
            name: 'Встречи',
            productIds: [s.product.id],
        });
        expect(JSON.stringify(agent)).toContain('Встречи');
        const agentId = only(
            [...s.fx.catalog.agents.values()].filter((a) => a.name === 'Встречи'),
        ).id;

        const renamed = await call(s.tools, 'update_agent', { agentId, name: 'Встречи 2' });
        expect(JSON.stringify(renamed)).toContain('Встречи 2');

        const archived = await call(s.tools, 'archive_agent', { agentId });
        expect(archived.error).toBeUndefined();
        expect(
            only([...s.fx.catalog.agents.values()].filter((a) => a.id === agentId)).archivedAt,
        ).not.toBeNull();
        const restored = await call(s.tools, 'restore_agent', { agentId });
        expect(restored.error).toBeUndefined();
        expect(
            only([...s.fx.catalog.agents.values()].filter((a) => a.id === agentId)).archivedAt,
        ).toBeNull();

        await call(s.tools, 'create_skill', { agentId, name: 'Сводка', description: 'Текст' });
        const skillId = only(
            [...s.fx.skills.byId.values()].filter((item) => item.name.value === 'Сводка'),
        ).id;

        const updated = await call(s.tools, 'update_skill', {
            skillId,
            description: 'Новый текст',
        });
        expect(JSON.stringify(updated)).toContain('Новый текст');

        const moved = await call(s.tools, 'change_skill_status', { skillId, status: 'in_dev' });
        expect(JSON.stringify(moved)).toContain('in_dev');

        const skillArchived = await call(s.tools, 'archive_skill', { skillId });
        expect(skillArchived.error).toBeUndefined();
        const skillRestored = await call(s.tools, 'restore_skill', { skillId });
        expect(skillRestored.error).toBeUndefined();
    });

    it('недопустимый переход статуса: текст с допустимыми следующими статусами', async () => {
        s.roles.roles = ['developer'];

        const result = await call(s.tools, 'change_skill_status', {
            skillId: s.planned.id,
            status: 'launched',
        });

        expect(String(result.error)).toContain('in_dev');
        expect(
            only([...s.fx.skills.byId.values()].filter((k) => k.id === s.planned.id)).status,
        ).toBe('planned');
    });

    it('слишком длинное описание навыка -> текст с названием поля, навык не меняется', async () => {
        s.roles.roles = ['developer'];
        const before = only(
            [...s.fx.skills.byId.values()].filter((k) => k.id === s.planned.id),
        ).description;

        const updated = await call(s.tools, 'update_skill', {
            skillId: s.planned.id,
            description: 'а'.repeat(10_001),
        });
        const created = await call(s.tools, 'create_skill', {
            agentId: s.planned.agentId,
            name: 'Длинный',
            description: 'а'.repeat(10_001),
        });

        expect(String(updated.error)).toContain('описание навыка');
        expect(String(created.error)).toContain('описание навыка');
        expect(
            only([...s.fx.skills.byId.values()].filter((k) => k.id === s.planned.id)).description,
        ).toBe(before);
        expect([...s.fx.skills.byId.values()].some((k) => k.name.value === 'Длинный')).toBe(false);
    });

    it('занятое название агента -> понятный текст', async () => {
        s.roles.roles = ['developer'];

        const result = await call(s.tools, 'create_agent', {
            name: 'задачи',
            productIds: [s.product.id],
        });

        expect(String(result.error)).toContain('агент с таким названием уже есть');
    });
});
