import { Module, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PinoLogger } from 'nestjs-pino';
import { PostgresModule } from '../../database/postgres/postgres.module';
import { PORTAL_AGENT_CAPABILITY } from '../../shared/agent-capability';
import { assertSkillsPresent } from '../../shared/agent-skills';
import type { Env } from '../../shared/config/env.schema';
import { createChatModel } from '../../shared/llm';
import { AuthModule } from '../auth/auth.module';
import { FilesModule } from '../files/files.module';
import { PortalActorRoles } from './domain/ports/portal-actor-roles.port';
import { AuthPortalActorRoles } from './infrastructure/auth-portal-actor-roles';
import {
    PORTAL_AGENT_SKILLS_DIR,
    PORTAL_AGENT_REQUIRED_SKILLS,
} from './interface/agent/portal-agent-skills';
import { PortalAgentCapability } from './interface/agent/portal-agent.capability';
import type { PortalToolsDeps } from './interface/agent/portal-tools';
import { PORTAL_AGENT_CONFIG } from './portal.config';
import { DomainEventRegistry } from '../../shared/outbox/application/domain-event-registry';
import { AcceptRequestUseCase } from './application/accept-request.use-case';
import { ArchiveAgentUseCase } from './application/archive-agent.use-case';
import { ArchiveSkillUseCase } from './application/archive-skill.use-case';
import { ChangeBugStatusUseCase } from './application/change-bug-status.use-case';
import { ChangeSkillStatusUseCase } from './application/change-skill-status.use-case';
import { EditCommentUseCase } from './application/edit-comment.use-case';
import { CatalogEntryCreator } from './application/catalog-entry-creator';
import { CreateAgentUseCase } from './application/create-agent.use-case';
import { CreateProductUseCase } from './application/create-product.use-case';
import { UpdateAgentUseCase } from './application/update-agent.use-case';
import { UpdateProductUseCase } from './application/update-product.use-case';
import { UpdateSkillUseCase } from './application/update-skill.use-case';
import { CreateSkillUseCase } from './application/create-skill.use-case';
import { GetArchiveUseCase } from './application/get-archive.use-case';
import { GetAgentGuideUseCase } from './application/get-agent-guide.use-case';
import { SaveAgentGuideUseCase } from './application/save-agent-guide.use-case';
import { SetProductDepartmentsUseCase } from './application/set-product-departments.use-case';
import { GetBugUseCase } from './application/get-bug.use-case';
import { GetCatalogUseCase } from './application/get-catalog.use-case';
import { CreateRequestAttachmentLinkUseCase } from './application/create-request-attachment-link.use-case';
import { DeleteRequestAttachmentUseCase } from './application/delete-request-attachment.use-case';
import { GetRequestUseCase } from './application/get-request.use-case';
import { ListAgentsUseCase } from './application/list-agents.use-case';
import { EditBugCommentUseCase } from './application/edit-bug-comment.use-case';
import { ListBugCommentsUseCase } from './application/list-bug-comments.use-case';
import { ListBugQueueUseCase } from './application/list-bug-queue.use-case';
import { ListMyBugsUseCase } from './application/list-my-bugs.use-case';
import { PostBugCommentUseCase } from './application/post-bug-comment.use-case';
import { ReportBugUseCase } from './application/report-bug.use-case';
import { ListCommentsUseCase } from './application/list-comments.use-case';
import { ListMyRequestsUseCase } from './application/list-my-requests.use-case';
import { ListQueueUseCase } from './application/list-queue.use-case';
import { GetSkillUseCase } from './application/get-skill.use-case';
import { ListSkillsByAgentUseCase } from './application/list-skills-by-agent.use-case';
import { ListSkillsUseCase } from './application/list-skills.use-case';
import { PostCommentUseCase } from './application/post-comment.use-case';
import { RejectRequestUseCase } from './application/reject-request.use-case';
import { SeedPortalCatalogUseCase } from './application/seed-portal-catalog.use-case';
import { SubmitRequestUseCase } from './application/submit-request.use-case';
import { TakeRequestUseCase } from './application/take-request.use-case';
import { registerPortalEvents } from './contracts/register-portal-events';
import { BugCommentQuery } from './domain/ports/bug-comment-query.port';
import { BugCommentRepository } from './domain/ports/bug-comment-repository.port';
import { BugQuery } from './domain/ports/bug-query.port';
import { BugRepository } from './domain/ports/bug-repository.port';
import { CatalogRepository } from './domain/ports/catalog-repository.port';
import { CatalogQuery } from './domain/ports/catalog-query.port';
import { AgentGuideQuery } from './domain/ports/agent-guide-query.port';
import { AgentGuideRepository } from './domain/ports/agent-guide-repository.port';
import { DepartmentLookupPort } from './domain/ports/department-lookup.port';
import { ProductAccessRepository } from './domain/ports/product-access-repository.port';
import { Clock } from './domain/ports/clock.port';
import { CommentQuery } from './domain/ports/comment-query.port';
import { CommentRepository } from './domain/ports/comment-repository.port';
import { RequestAttachmentFilesPort } from './domain/ports/request-attachment-files.port';
import { RequestQuery } from './domain/ports/request-query.port';
import { RequestRepository } from './domain/ports/request-repository.port';
import { SkillQuery } from './domain/ports/skill-query.port';
import { SkillRepository } from './domain/ports/skill-repository.port';
import { SlonikAgentGuideQuery } from './infrastructure/slonik-agent-guide.query';
import { SlonikAgentGuideRepository } from './infrastructure/slonik-agent-guide.repository';
import { SlonikDepartmentLookup } from './infrastructure/slonik-department-lookup';
import { SlonikProductAccessRepository } from './infrastructure/slonik-product-access.repository';
import { SlonikBugCommentQuery } from './infrastructure/slonik-bug-comment.query';
import { SlonikBugCommentRepository } from './infrastructure/slonik-bug-comment.repository';
import { SlonikBugQuery } from './infrastructure/slonik-bug.query';
import { SlonikBugRepository } from './infrastructure/slonik-bug.repository';
import { SlonikCatalogRepository } from './infrastructure/slonik-catalog.repository';
import { SlonikCatalogQuery } from './infrastructure/slonik-catalog.query';
import { SlonikCommentQuery } from './infrastructure/slonik-comment.query';
import { SlonikCommentRepository } from './infrastructure/slonik-comment.repository';
import { SlonikRequestQuery } from './infrastructure/slonik-request.query';
import { SlonikRequestRepository } from './infrastructure/slonik-request.repository';
import { RequestAttachmentFiles } from './infrastructure/files/request-attachment-files';
import { SlonikSkillQuery } from './infrastructure/slonik-skill.query';
import { SlonikSkillRepository } from './infrastructure/slonik-skill.repository';
import { SystemClock } from './infrastructure/system-clock';
import { BugCommentsController } from './interface/http/bug-comments.controller';
import { BugsController } from './interface/http/bugs.controller';
import { CatalogController } from './interface/http/catalog.controller';
import { CommentsController } from './interface/http/comments.controller';
import { GuidesController } from './interface/http/guides.controller';
import { RequestsController } from './interface/http/requests.controller';
import { SkillsController } from './interface/http/skills.controller';
import { registerPortalErrorStatuses } from './interface/portal-error-status';

// Каталог, навыки и заявки портала Featurer. Маршруты защищены глобальными JwtAuthGuard и RolesGuard из AuthModule.
@Module({
    imports: [PostgresModule, AuthModule, FilesModule],
    controllers: [
        RequestsController,
        CommentsController,
        BugsController,
        BugCommentsController,
        SkillsController,
        CatalogController,
        GuidesController,
    ],
    providers: [
        SubmitRequestUseCase,
        CreateRequestAttachmentLinkUseCase,
        DeleteRequestAttachmentUseCase,
        ListMyRequestsUseCase,
        GetRequestUseCase,
        ListQueueUseCase,
        TakeRequestUseCase,
        AcceptRequestUseCase,
        RejectRequestUseCase,
        ListAgentsUseCase,
        CreateSkillUseCase,
        ListSkillsUseCase,
        ListSkillsByAgentUseCase,
        GetSkillUseCase,
        ChangeSkillStatusUseCase,
        ArchiveSkillUseCase,
        ArchiveAgentUseCase,
        GetCatalogUseCase,
        GetArchiveUseCase,
        ListCommentsUseCase,
        PostCommentUseCase,
        EditCommentUseCase,
        ReportBugUseCase,
        ListMyBugsUseCase,
        ListBugQueueUseCase,
        GetBugUseCase,
        ChangeBugStatusUseCase,
        ListBugCommentsUseCase,
        PostBugCommentUseCase,
        EditBugCommentUseCase,
        GetAgentGuideUseCase,
        SaveAgentGuideUseCase,
        SetProductDepartmentsUseCase,
        CatalogEntryCreator,
        CreateProductUseCase,
        UpdateProductUseCase,
        CreateAgentUseCase,
        UpdateAgentUseCase,
        UpdateSkillUseCase,
        SeedPortalCatalogUseCase,
        { provide: Clock, useClass: SystemClock },
        { provide: RequestRepository, useClass: SlonikRequestRepository },
        { provide: RequestQuery, useClass: SlonikRequestQuery },
        { provide: RequestAttachmentFilesPort, useClass: RequestAttachmentFiles },
        { provide: SkillRepository, useClass: SlonikSkillRepository },
        { provide: SkillQuery, useClass: SlonikSkillQuery },
        { provide: CatalogRepository, useClass: SlonikCatalogRepository },
        { provide: CatalogQuery, useClass: SlonikCatalogQuery },
        { provide: CommentRepository, useClass: SlonikCommentRepository },
        { provide: CommentQuery, useClass: SlonikCommentQuery },
        { provide: BugRepository, useClass: SlonikBugRepository },
        { provide: BugQuery, useClass: SlonikBugQuery },
        { provide: BugCommentRepository, useClass: SlonikBugCommentRepository },
        { provide: BugCommentQuery, useClass: SlonikBugCommentQuery },
        { provide: AgentGuideRepository, useClass: SlonikAgentGuideRepository },
        { provide: AgentGuideQuery, useClass: SlonikAgentGuideQuery },
        { provide: ProductAccessRepository, useClass: SlonikProductAccessRepository },
        { provide: DepartmentLookupPort, useClass: SlonikDepartmentLookup },
        { provide: PortalActorRoles, useClass: AuthPortalActorRoles },
        {
            provide: PORTAL_AGENT_CAPABILITY,
            inject: [
                ConfigService,
                PinoLogger,
                PortalActorRoles,
                DepartmentLookupPort,
                GetCatalogUseCase,
                GetAgentGuideUseCase,
                GetArchiveUseCase,
                SubmitRequestUseCase,
                ListMyRequestsUseCase,
                GetRequestUseCase,
                CreateProductUseCase,
                UpdateProductUseCase,
                SetProductDepartmentsUseCase,
                CreateAgentUseCase,
                UpdateAgentUseCase,
                ArchiveAgentUseCase,
                CreateSkillUseCase,
                UpdateSkillUseCase,
                ChangeSkillStatusUseCase,
                ArchiveSkillUseCase,
                SaveAgentGuideUseCase,
            ],
            useFactory: (
                config: ConfigService<Env, true>,
                logger: PinoLogger,
                roles: PortalActorRoles,
                departments: DepartmentLookupPort,
                getCatalog: GetCatalogUseCase,
                getAgentGuide: GetAgentGuideUseCase,
                getArchive: GetArchiveUseCase,
                submitRequest: SubmitRequestUseCase,
                listMyRequests: ListMyRequestsUseCase,
                getRequest: GetRequestUseCase,
                createProduct: CreateProductUseCase,
                updateProduct: UpdateProductUseCase,
                setProductDepartments: SetProductDepartmentsUseCase,
                createAgent: CreateAgentUseCase,
                updateAgent: UpdateAgentUseCase,
                archiveAgent: ArchiveAgentUseCase,
                createSkill: CreateSkillUseCase,
                updateSkill: UpdateSkillUseCase,
                changeSkillStatus: ChangeSkillStatusUseCase,
                archiveSkill: ArchiveSkillUseCase,
                saveAgentGuide: SaveAgentGuideUseCase,
            ): PortalAgentCapability => {
                assertSkillsPresent(PORTAL_AGENT_SKILLS_DIR, PORTAL_AGENT_REQUIRED_SKILLS);
                logger.setContext(PortalAgentCapability.name);
                const deps: PortalToolsDeps = {
                    roles,
                    logger,
                    departments,
                    getCatalog,
                    getAgentGuide,
                    getArchive,
                    submitRequest,
                    listMyRequests,
                    getRequest,
                    createProduct,
                    updateProduct,
                    setProductDepartments,
                    createAgent,
                    updateAgent,
                    archiveAgent,
                    createSkill,
                    updateSkill,
                    changeSkillStatus,
                    archiveSkill,
                    saveAgentGuide,
                };
                return new PortalAgentCapability(
                    deps,
                    createChatModel(config, PORTAL_AGENT_CONFIG.model),
                    PORTAL_AGENT_SKILLS_DIR,
                );
            },
        },
    ],
    exports: [
        PORTAL_AGENT_CAPABILITY,
        SeedPortalCatalogUseCase,
        Clock,
        RequestRepository,
        RequestQuery,
        SkillRepository,
        SkillQuery,
        CatalogRepository,
        CatalogQuery,
    ],
})
export class PortalModule implements OnModuleInit {
    constructor(private readonly events: DomainEventRegistry) {}

    onModuleInit(): void {
        registerPortalErrorStatuses();
        registerPortalEvents(this.events);
    }
}
