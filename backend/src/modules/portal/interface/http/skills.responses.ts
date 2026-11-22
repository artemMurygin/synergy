import { ApiProperty } from '@nestjs/swagger';
import type { Page } from '../../application/request-view';
import type { SkillAgentGroupView, SkillDetailView, SkillView } from '../../application/skill-view';
import type { ProductRef } from '../../domain/ports/catalog-query.port';
import type { AgentWithProducts } from '../../domain/ports/catalog-repository.port';
import { SKILL_STATUSES, type SkillStatus } from '../../domain/skill-status';

const UUID_EXAMPLE = '2cdc8ab1-6d50-49cc-ba14-54e4ac7ec231';

class RefResponse {
    @ApiProperty({ example: UUID_EXAMPLE })
    readonly id!: string;

    @ApiProperty()
    readonly name!: string;
}

export class ProductRefResponse {
    @ApiProperty({ example: UUID_EXAMPLE })
    readonly id!: string;

    @ApiProperty({ example: 'control-center' })
    readonly slug!: string;

    @ApiProperty()
    readonly name!: string;
}

export function toProductRefs(products: readonly ProductRef[]): ProductRefResponse[] {
    return products.map((product) => ({ id: product.id, slug: product.slug, name: product.name }));
}

export class AgentResponse {
    @ApiProperty({ example: UUID_EXAMPLE })
    readonly id: string;

    @ApiProperty({ example: 'Ассистент' })
    readonly name: string;

    @ApiProperty({ type: [ProductRefResponse], description: 'Продукты агента, по slug' })
    readonly products: ProductRefResponse[];

    @ApiProperty({
        type: String,
        nullable: true,
        example: null,
        description: 'Время архивации; null у активного агента',
    })
    readonly archivedAt: string | null;

    constructor(source: {
        id: string;
        name: string;
        products: readonly ProductRef[];
        archivedAt: Date | null;
    }) {
        this.id = source.id;
        this.name = source.name;
        this.products = toProductRefs(source.products);
        this.archivedAt = source.archivedAt?.toISOString() ?? null;
    }

    static fromListItem({ agent, products }: AgentWithProducts): AgentResponse {
        return new AgentResponse({
            id: agent.id,
            name: agent.name,
            products,
            archivedAt: agent.archivedAt,
        });
    }
}

export class SkillResponse {
    @ApiProperty({ example: UUID_EXAMPLE })
    readonly id: string;

    @ApiProperty()
    readonly name: string;

    @ApiProperty()
    readonly description: string;

    @ApiProperty({ enum: SKILL_STATUSES })
    readonly status: SkillStatus;

    @ApiProperty({
        enum: SKILL_STATUSES,
        isArray: true,
        description: 'Допустимые переходы из текущего статуса',
    })
    readonly nextStatuses: SkillStatus[];

    @ApiProperty({ type: RefResponse })
    readonly agent: RefResponse;

    @ApiProperty({ type: [ProductRefResponse], description: 'Продукты агента, по slug' })
    readonly products: ProductRefResponse[];

    @ApiProperty({ description: 'Число привязанных заявок' })
    readonly requestsCount: number;

    @ApiProperty({ example: '2026-11-06T10:00:00.000Z' })
    readonly createdAt: string;

    @ApiProperty({ example: '2026-11-06T11:00:00.000Z' })
    readonly statusChangedAt: string;

    @ApiProperty({ type: String, nullable: true, description: 'Первый запуск; null до запуска' })
    readonly launchedAt: string | null;

    @ApiProperty({ type: String, nullable: true, description: 'Время архивации; null у активного' })
    readonly archivedAt: string | null;

    constructor(view: SkillView) {
        this.id = view.id;
        this.name = view.name;
        this.description = view.description;
        this.status = view.status;
        this.nextStatuses = view.nextStatuses;
        this.agent = { id: view.agent.id, name: view.agent.name };
        this.products = toProductRefs(view.products);
        this.requestsCount = view.linkedRequestCount;
        this.createdAt = view.createdAt.toISOString();
        this.statusChangedAt = view.statusChangedAt.toISOString();
        this.launchedAt = view.launchedAt?.toISOString() ?? null;
        this.archivedAt = view.archivedAt?.toISOString() ?? null;
    }
}

export class LinkedRequestAuthorResponse {
    @ApiProperty({ example: UUID_EXAMPLE })
    readonly id!: string;

    @ApiProperty({ example: 'ivanov' })
    readonly login!: string;

    @ApiProperty({ example: 'Иванов Иван Иванович', description: 'Без ФИО равно логину' })
    readonly fullName!: string;
}

export class LinkedRequestResponse {
    @ApiProperty({ example: UUID_EXAMPLE })
    readonly id: string;

    @ApiProperty()
    readonly title: string;

    @ApiProperty({ type: LinkedRequestAuthorResponse })
    readonly author: LinkedRequestAuthorResponse;

    @ApiProperty({ example: '2026-11-06T10:00:00.000Z' })
    readonly createdAt: string;

    constructor(view: NonNullable<SkillDetailView['requests']>[number]) {
        this.id = view.id;
        this.title = view.title;
        this.author = {
            id: view.author.id,
            login: view.author.login,
            fullName: view.author.fullName,
        };
        this.createdAt = view.createdAt.toISOString();
    }
}

export class SkillDetailResponse extends SkillResponse {
    @ApiProperty({
        type: [LinkedRequestResponse],
        nullable: true,
        description: 'Привязанные заявки, новые первыми; null для ролей, кроме developer',
    })
    readonly requests: LinkedRequestResponse[] | null;

    constructor(view: SkillDetailView) {
        super(view);
        this.requests = view.requests?.map((request) => new LinkedRequestResponse(request)) ?? null;
    }
}

export class SkillAgentGroupResponse {
    @ApiProperty({ type: RefResponse })
    readonly agent: RefResponse;

    @ApiProperty({ type: [ProductRefResponse], description: 'Продукты агента, по slug' })
    readonly products: ProductRefResponse[];

    @ApiProperty({ type: [SkillResponse] })
    readonly skills: SkillResponse[];

    constructor(group: SkillAgentGroupView) {
        this.agent = { id: group.agent.id, name: group.agent.name };
        this.products = toProductRefs(group.products);
        this.skills = group.skills.map((skill) => new SkillResponse(skill));
    }
}

export class SkillsByAgentResponse {
    @ApiProperty({ type: [SkillAgentGroupResponse] })
    readonly groups: SkillAgentGroupResponse[];

    @ApiProperty({ description: 'Всего навыков во всех группах' })
    readonly total: number;

    constructor(result: { groups: SkillAgentGroupView[]; total: number }) {
        this.groups = result.groups.map((group) => new SkillAgentGroupResponse(group));
        this.total = result.total;
    }
}

export class SkillListResponse {
    @ApiProperty({ type: [SkillResponse] })
    readonly items: SkillResponse[];

    @ApiProperty()
    readonly total: number;

    @ApiProperty()
    readonly limit: number;

    @ApiProperty()
    readonly page: number;

    constructor(result: Page<SkillView>, paging: { limit: number; page: number }) {
        this.items = result.items.map((view) => new SkillResponse(view));
        this.total = result.total;
        this.limit = paging.limit;
        this.page = paging.page;
    }
}
