import { tool } from 'langchain';
import type { PinoLogger } from 'nestjs-pino';
import { z } from 'zod';
import type { AgentRunContext } from '../../../../shared/agent-capability';
import { ArgumentInvalidError } from '../../../../shared/errors';
import type { ArchiveAgentUseCase } from '../../application/archive-agent.use-case';
import type { ArchiveSkillUseCase } from '../../application/archive-skill.use-case';
import type { ChangeSkillStatusUseCase } from '../../application/change-skill-status.use-case';
import type { CreateAgentUseCase } from '../../application/create-agent.use-case';
import type { CreateProductUseCase } from '../../application/create-product.use-case';
import type { CreateSkillUseCase } from '../../application/create-skill.use-case';
import type { GetAgentGuideUseCase } from '../../application/get-agent-guide.use-case';
import type { GetArchiveUseCase } from '../../application/get-archive.use-case';
import type { GetCatalogUseCase } from '../../application/get-catalog.use-case';
import type { GetRequestUseCase } from '../../application/get-request.use-case';
import type { ListMyRequestsUseCase } from '../../application/list-my-requests.use-case';
import type { RequestView } from '../../application/request-view';
import type { SaveAgentGuideUseCase } from '../../application/save-agent-guide.use-case';
import type { SetProductDepartmentsUseCase } from '../../application/set-product-departments.use-case';
import type { SkillView } from '../../application/skill-view';
import type { SubmitRequestUseCase } from '../../application/submit-request.use-case';
import type { UpdateAgentUseCase } from '../../application/update-agent.use-case';
import type { UpdateProductUseCase } from '../../application/update-product.use-case';
import type { UpdateSkillUseCase } from '../../application/update-skill.use-case';
import { DetailText } from '../../domain/detail-text';
import { Frequency, FREQUENCY_PERIODS } from '../../domain/frequency';
import { PriorUsage } from '../../domain/prior-usage';
import { ProcessText } from '../../domain/process-text';
import type { DepartmentLookupPort } from '../../domain/ports/department-lookup.port';
import type { PortalActorRoles } from '../../domain/ports/portal-actor-roles.port';
import {
    isAllowed,
    requiredRole,
    type PortalAction,
    type PortalRole,
} from '../../domain/portal-action-policy';
import { RequestTitle } from '../../domain/request-title';
import { SKILL_STATUSES, SkillStatus } from '../../domain/skill-status';
import { explainPortalError } from './portal-tool-errors';

export interface PortalToolsDeps {
    readonly roles: PortalActorRoles;
    readonly logger: Pick<PinoLogger, 'error'>;
    readonly departments: DepartmentLookupPort;
    readonly getCatalog: GetCatalogUseCase;
    readonly getAgentGuide: GetAgentGuideUseCase;
    readonly getArchive: GetArchiveUseCase;
    readonly submitRequest: SubmitRequestUseCase;
    readonly listMyRequests: ListMyRequestsUseCase;
    readonly getRequest: GetRequestUseCase;
    readonly createProduct: CreateProductUseCase;
    readonly updateProduct: UpdateProductUseCase;
    readonly setProductDepartments: SetProductDepartmentsUseCase;
    readonly createAgent: CreateAgentUseCase;
    readonly updateAgent: UpdateAgentUseCase;
    readonly archiveAgent: ArchiveAgentUseCase;
    readonly createSkill: CreateSkillUseCase;
    readonly updateSkill: UpdateSkillUseCase;
    readonly changeSkillStatus: ChangeSkillStatusUseCase;
    readonly archiveSkill: ArchiveSkillUseCase;
    readonly saveAgentGuide: SaveAgentGuideUseCase;
}

const REQUESTS_LIMIT = 50;
const GENERIC_FAILURE = 'Не удалось выполнить действие: попробуй позже';

const ROLE_DENIAL: Record<PortalRole, string> = {
    admin: 'Действие доступно только администраторам: данные не изменены, повторять не нужно',
    developer: 'Действие доступно только разработчикам: данные не изменены, повторять не нужно',
};

class ToolInputError extends Error {}

function json(value: unknown): string {
    return JSON.stringify(value);
}

function withField<T>(field: string, build: () => T): T {
    try {
        return build();
    } catch (error: unknown) {
        if (error instanceof ArgumentInvalidError) {
            throw new ToolInputError(`Недопустимое поле «${field}»: ${error.message}`);
        }
        throw error;
    }
}

function assertPositiveInteger(field: string, value: number): void {
    if (!Number.isInteger(value) || value <= 0) {
        throw new ToolInputError(`Недопустимое поле «${field}»: нужно целое число больше нуля`);
    }
}

function presentRequest(view: RequestView): Record<string, unknown> {
    return {
        id: view.id,
        title: view.title,
        status: view.status.label,
        statusCode: view.status.code,
        createdAt: view.createdAt.toISOString(),
        currentProcess: view.currentProcess,
        desiredOutcome: view.desiredOutcome,
        dataSources: view.dataSources,
        companyBenefit: view.companyBenefit,
        priorUsage: view.priorUsage,
        frequency: view.frequency,
        minutesPerRun: view.minutesPerRun,
        peopleCount: view.peopleCount,
        rejectReason: view.status.code === 'rejected' ? view.rejectReason : null,
        skill:
            view.skill === null
                ? null
                : { name: view.skill.name, description: view.skill.description },
    };
}

function presentSkill(view: SkillView): Record<string, unknown> {
    return {
        id: view.id,
        name: view.name,
        description: view.description,
        status: view.status,
        agent: view.agent.name,
        archived: view.archivedAt !== null,
        nextStatuses: view.nextStatuses,
    };
}

const idArg = (what: string): z.ZodString => z.string().describe(`${what} id from get_catalog`);

const requestSchema = z.object({
    title: z.string().describe('Request title'),
    currentProcess: z.string().describe('How the task is done now'),
    desiredOutcome: z.string().describe('Desired result'),
    dataSources: z.string().describe('Data sources'),
    companyBenefit: z.string().describe('Benefit for the company'),
    priorUsage: z
        .object({
            used: z.boolean().describe('Whether the user already tried to solve it with AI'),
            details: z
                .string()
                .optional()
                .describe('Required when used is true, forbidden otherwise'),
        })
        .describe('Prior attempts with AI'),
    frequency: z.object({
        count: z.number().describe('How many times per period'),
        period: z.string().describe(`One of: ${FREQUENCY_PERIODS.join(', ')}`),
    }),
    minutesPerRun: z.number().describe('Minutes per run'),
    peopleCount: z.number().describe('How many people do this'),
});

/**
 * Tools of the portal agent over the portal use cases.
 * The acting user comes only from the run context; roles are read fresh on every call and
 * checked against the action table before any use case is invoked.
 */
// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- tool() generics are inferred per tool
export function createPortalTools(deps: PortalToolsDeps, ctx: AgentRunContext) {
    const guarded = (
        name: string,
        action: PortalAction,
        run: () => Promise<unknown>,
    ): Promise<string> =>
        (async (): Promise<string> => {
            try {
                const roles = await deps.roles.systemRoles(ctx.userId);
                if (!isAllowed(action, roles)) {
                    const role = requiredRole(action);
                    return json({ error: role === null ? GENERIC_FAILURE : ROLE_DENIAL[role] });
                }
                return json(await run());
            } catch (error: unknown) {
                if (error instanceof ToolInputError) return json({ error: error.message });
                const text = explainPortalError(error);
                if (text !== null) return json({ error: text });
                deps.logger.error(
                    { err: error, userId: ctx.userId, tool: name },
                    'Portal tool failed',
                );
                return json({ error: GENERIC_FAILURE });
            }
        })();

    const getCatalog = tool(
        (input) =>
            guarded('get_catalog', 'catalog.read', async () => {
                const catalog = await deps.getCatalog.execute();
                return {
                    products: catalog.products.map((product) => ({
                        id: product.id,
                        name: product.name,
                        departments: product.departments.map((department) => department.name),
                        agents: product.agents.map((agent) => ({
                            id: agent.id,
                            name: agent.name,
                            status: agent.status,
                            skills: agent.skills
                                .filter(
                                    (skill) =>
                                        input.onlyLaunched !== true || skill.status === 'launched',
                                )
                                .map((skill) => ({
                                    id: skill.id,
                                    name: skill.name,
                                    description: skill.description,
                                    status: skill.status,
                                    statusChangedAt: skill.statusChangedAt.toISOString(),
                                    nextStatuses: skill.nextStatuses,
                                })),
                        })),
                    })),
                };
            }),
        {
            name: 'get_catalog',
            description:
                'Catalog of the portal: products with departments, non-archived agents and their skills with statuses. onlyLaunched=true keeps only launched skills (what works now). Ids are for later calls; never show them to the user.',
            schema: z.object({
                onlyLaunched: z.boolean().optional().describe('Only skills with status launched'),
            }),
        },
    );

    const getAgentGuide = tool(
        (input) =>
            guarded('get_agent_guide', 'guide.read', async () => {
                const guide = await deps.getAgentGuide.execute({ agentId: input.agentId });
                return { body: guide.body, updatedAt: guide.updatedAt?.toISOString() ?? null };
            }),
        {
            name: 'get_agent_guide',
            description: 'Guide (instruction) of an agent; body is null when there is none.',
            schema: z.object({ agentId: idArg('Agent') }),
        },
    );

    const getArchive = tool(
        () =>
            guarded('get_archive', 'archive.read', async () => {
                const archive = await deps.getArchive.execute();
                return {
                    agents: archive.agents.map((agent) => ({
                        id: agent.id,
                        name: agent.name,
                        products: agent.products.map((product) => product.name),
                        skillsCount: agent.skillsCount,
                        archivedAt: agent.archivedAt.toISOString(),
                    })),
                    skills: archive.skills.map((skill) => ({
                        id: skill.id,
                        name: skill.name,
                        agent: skill.agent.name,
                        status: skill.status,
                        archivedAt: skill.archivedAt.toISOString(),
                    })),
                };
            }),
        {
            name: 'get_archive',
            description: 'Archived agents and skills; developers only.',
            schema: z.object({}),
        },
    );

    const listDepartments = tool(
        () =>
            guarded('list_departments', 'product.set_departments', async () => ({
                departments: await deps.departments.listAll(),
            })),
        {
            name: 'list_departments',
            description: 'Active departments with ids for set_product_departments; admins only.',
            schema: z.object({}),
        },
    );

    const submitRequest = tool(
        (input) =>
            guarded('submit_request', 'request.submit', async () => {
                withField('title', () => RequestTitle.of(input.title));
                withField('currentProcess', () => ProcessText.of(input.currentProcess));
                withField('desiredOutcome', () => ProcessText.of(input.desiredOutcome));
                withField('dataSources', () => DetailText.of(input.dataSources));
                withField('companyBenefit', () => DetailText.of(input.companyBenefit));
                withField('priorUsage', () => PriorUsage.of(input.priorUsage));
                withField('frequency', () =>
                    Frequency.of(input.frequency.count, input.frequency.period),
                );
                assertPositiveInteger('minutesPerRun', input.minutesPerRun);
                assertPositiveInteger('peopleCount', input.peopleCount);
                const view = await deps.submitRequest.execute({ ...input, authorId: ctx.userId });
                return { submitted: true, request: presentRequest(view) };
            }),
        {
            name: 'submit_request',
            description:
                'Submit a request for a new skill on behalf of the user, only after the user confirmed the shown card. No attachments. All fields are required; ask for missing ones, never invent them.',
            schema: requestSchema,
        },
    );

    const listMyRequests = tool(
        () =>
            guarded('list_my_requests', 'request.read_own', async () => {
                const page = await deps.listMyRequests.execute({
                    authorId: ctx.userId,
                    limit: REQUESTS_LIMIT,
                    page: 0,
                });
                return {
                    total: page.total,
                    requests: page.items.map((view) => ({
                        id: view.id,
                        title: view.title,
                        status: view.status.label,
                        createdAt: view.createdAt.toISOString(),
                    })),
                };
            }),
        {
            name: 'list_my_requests',
            description: 'Requests of the current user with status and submission time.',
            schema: z.object({}),
        },
    );

    const getRequest = tool(
        (input) =>
            guarded('get_request', 'request.read_own', async () => {
                const view = await deps.getRequest.execute({
                    actorId: ctx.userId,
                    roles: [],
                    requestId: input.requestId,
                });
                return { request: presentRequest(view) };
            }),
        {
            name: 'get_request',
            description:
                "One request of the current user with its fields; a rejected one has the reason, an accepted one the skill name and description. Another user's request is reported as not found.",
            schema: z.object({
                requestId: z.string().describe('Request id from list_my_requests'),
            }),
        },
    );

    const createProduct = tool(
        (input) =>
            guarded('create_product', 'product.create', async () => ({
                product: await deps.createProduct.execute({ name: input.name }),
            })),
        {
            name: 'create_product',
            description: 'Create a product (admins only). Only after the user confirmed the card.',
            schema: z.object({ name: z.string().describe('Product name') }),
        },
    );

    const updateProduct = tool(
        (input) =>
            guarded('update_product', 'product.update', async () => ({
                product: await deps.updateProduct.execute({
                    productId: input.productId,
                    name: input.name,
                }),
            })),
        {
            name: 'update_product',
            description: 'Rename a product (admins only). Only after the user confirmed the card.',
            schema: z.object({
                productId: idArg('Product'),
                name: z.string().describe('New name'),
            }),
        },
    );

    const setProductDepartments = tool(
        (input) =>
            guarded('set_product_departments', 'product.set_departments', async () => {
                const product = await deps.setProductDepartments.execute({
                    productId: input.productId,
                    departmentIds: input.departmentIds,
                });
                return {
                    product: {
                        id: product.id,
                        name: product.name,
                        departments: product.departments.map((department) => department.name),
                    },
                };
            }),
        {
            name: 'set_product_departments',
            description:
                'Replace the whole set of departments of a product (admins only). Ids from list_departments. Only after the user confirmed the card.',
            schema: z.object({
                productId: idArg('Product'),
                departmentIds: z.array(z.string()).describe('Department ids from list_departments'),
            }),
        },
    );

    const createAgent = tool(
        (input) =>
            guarded('create_agent', 'agent.create', async () => ({
                agent: await deps.createAgent.execute({
                    name: input.name,
                    productIds: input.productIds,
                }),
            })),
        {
            name: 'create_agent',
            description:
                'Create an agent in one or more products (developers only). Only after the user confirmed the card.',
            schema: z.object({
                name: z.string().describe('Agent name'),
                productIds: z.array(z.string()).describe('Product ids from get_catalog, not empty'),
            }),
        },
    );

    const updateAgent = tool(
        (input) =>
            guarded('update_agent', 'agent.update', async () => ({
                agent: await deps.updateAgent.execute({
                    agentId: input.agentId,
                    ...(input.name === undefined ? {} : { name: input.name }),
                    ...(input.productIds === undefined ? {} : { productIds: input.productIds }),
                }),
            })),
        {
            name: 'update_agent',
            description:
                'Change the name and/or products of an agent (developers only). Only after the user confirmed the card.',
            schema: z.object({
                agentId: idArg('Agent'),
                name: z.string().optional().describe('New name'),
                productIds: z.array(z.string()).optional().describe('New full set of product ids'),
            }),
        },
    );

    const archiveAgent = tool(
        (input) =>
            guarded('archive_agent', 'agent.archive', async () => ({
                agent: await deps.archiveAgent.archive(input.agentId),
            })),
        {
            name: 'archive_agent',
            description:
                'Archive an agent (developers only). Only after the user confirmed the card.',
            schema: z.object({ agentId: idArg('Agent') }),
        },
    );

    const restoreAgent = tool(
        (input) =>
            guarded('restore_agent', 'agent.archive', async () => ({
                agent: await deps.archiveAgent.restore(input.agentId),
            })),
        {
            name: 'restore_agent',
            description:
                'Restore an archived agent (developers only). Only after the user confirmed the card.',
            schema: z.object({ agentId: idArg('Agent') }),
        },
    );

    const createSkill = tool(
        (input) =>
            guarded('create_skill', 'skill.create', async () => ({
                skill: presentSkill(
                    await deps.createSkill.execute({
                        agentId: input.agentId,
                        name: input.name,
                        description: input.description,
                    }),
                ),
            })),
        {
            name: 'create_skill',
            description:
                'Create a skill with status planned for an agent (developers only). Only after the user confirmed the card.',
            schema: z.object({
                agentId: idArg('Agent'),
                name: z.string().describe('Skill name'),
                description: z.string().describe('Skill description'),
            }),
        },
    );

    const updateSkill = tool(
        (input) =>
            guarded('update_skill', 'skill.update', async () => ({
                skill: presentSkill(
                    await deps.updateSkill.execute({
                        skillId: input.skillId,
                        ...(input.name === undefined ? {} : { name: input.name }),
                        ...(input.description === undefined
                            ? {}
                            : { description: input.description }),
                    }),
                ),
            })),
        {
            name: 'update_skill',
            description:
                'Change the name and/or description of a skill, not its status (developers only). Only after the user confirmed the card.',
            schema: z.object({
                skillId: idArg('Skill'),
                name: z.string().optional().describe('New name'),
                description: z.string().optional().describe('New description'),
            }),
        },
    );

    const changeSkillStatus = tool(
        (input) =>
            guarded('change_skill_status', 'skill.change_status', async () => ({
                skill: presentSkill(
                    await deps.changeSkillStatus.execute({
                        skillId: input.skillId,
                        to: SkillStatus.parse(input.status),
                        changedBy: ctx.userId,
                    }),
                ),
            })),
        {
            name: 'change_skill_status',
            description: `Move a skill to another status by the transition table (developers only). Statuses: ${SKILL_STATUSES.join(', ')}. The card must list the allowed next statuses; only after the user confirmed.`,
            schema: z.object({
                skillId: idArg('Skill'),
                status: z.string().describe('Target status'),
            }),
        },
    );

    const archiveSkill = tool(
        (input) =>
            guarded('archive_skill', 'skill.archive', async () => ({
                skill: presentSkill(await deps.archiveSkill.archive(input.skillId)),
            })),
        {
            name: 'archive_skill',
            description:
                'Archive a skill (developers only). Only after the user confirmed the card.',
            schema: z.object({ skillId: idArg('Skill') }),
        },
    );

    const restoreSkill = tool(
        (input) =>
            guarded('restore_skill', 'skill.archive', async () => ({
                skill: presentSkill(await deps.archiveSkill.restore(input.skillId)),
            })),
        {
            name: 'restore_skill',
            description:
                'Restore an archived skill (developers only). Only after the user confirmed the card.',
            schema: z.object({ skillId: idArg('Skill') }),
        },
    );

    const saveAgentGuide = tool(
        (input) =>
            guarded('save_agent_guide', 'guide.save', async () => {
                const guide = await deps.saveAgentGuide.execute({
                    agentId: input.agentId,
                    actorId: ctx.userId,
                    body: input.body,
                });
                return { saved: true, hasGuide: guide.body !== null };
            }),
        {
            name: 'save_agent_guide',
            description:
                'Replace the guide (Markdown) of an agent; an empty body removes it (developers only). Only after the user confirmed the card.',
            schema: z.object({
                agentId: idArg('Agent'),
                body: z.string().describe('Full guide text in Markdown'),
            }),
        },
    );

    return {
        get_catalog: getCatalog,
        get_agent_guide: getAgentGuide,
        get_archive: getArchive,
        list_departments: listDepartments,
        submit_request: submitRequest,
        list_my_requests: listMyRequests,
        get_request: getRequest,
        create_product: createProduct,
        update_product: updateProduct,
        set_product_departments: setProductDepartments,
        create_agent: createAgent,
        update_agent: updateAgent,
        archive_agent: archiveAgent,
        restore_agent: restoreAgent,
        create_skill: createSkill,
        update_skill: updateSkill,
        change_skill_status: changeSkillStatus,
        archive_skill: archiveSkill,
        restore_skill: restoreSkill,
        save_agent_guide: saveAgentGuide,
    };
}

export type PortalTools = ReturnType<typeof createPortalTools>;
