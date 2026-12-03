import {
    Body,
    Controller,
    Delete,
    Get,
    HttpCode,
    HttpStatus,
    Param,
    Patch,
    Post,
    Query,
    UseFilters,
    type PipeTransform,
} from '@nestjs/common';
import {
    ApiBearerAuth,
    ApiBody,
    ApiOperation,
    ApiParam,
    ApiResponse,
    ApiTags,
} from '@nestjs/swagger';
import { ApiErrorResponse } from '../../../../shared/http/api-error.response';
import { zodToOpenApi } from '../../../../shared/http/zod-openapi';
import { ZodValidationPipe } from '../../../../shared/http/zod-validation.pipe';
import { CurrentUser, type AuthenticatedUser } from '../../../auth/interface/http/decorators';
import { GetCatalogDictionariesUseCase } from '../../application/use-cases/get-catalog-dictionaries.use-case';
import { GetEditImpactUseCase } from '../../application/use-cases/get-edit-impact.use-case';
import { ManageDictionariesUseCase } from '../../application/use-cases/manage-dictionaries.use-case';
import { ManageOrganisationsUseCase } from '../../application/use-cases/manage-organisations.use-case';
import { ManageQualificationProjectsUseCase } from '../../application/use-cases/manage-qualification-projects.use-case';
import type { DictionaryKind } from '../../domain/dictionary-entry';
import { CatalogEntityNotFoundError } from '../../domain/errors';
import { CatalogEditorExceptionFilter } from './catalog-editor-exception.filter';
import {
    CatalogDictionariesResponse,
    DictionaryEntryResponse,
    EditImpactResponse,
    OrganisationResponse,
    QualificationProjectResponse,
    toDictionariesResponse,
    toDictionaryEntryResponse,
    toOrganisationResponse,
    toProjectResponse,
} from './catalog-reference.responses';
import {
    createDictionaryBodySchema,
    createOrganisationBodySchema,
    createProjectBodySchema,
    DICTIONARY_SLUGS,
    impactQuerySchema,
    patchDictionaryBodySchema,
    patchOrganisationBodySchema,
    patchProjectBodySchema,
    versionQuerySchema,
    type CreateDictionaryBody,
    type CreateOrganisationBody,
    type CreateProjectBody,
    type ImpactQuery,
    type PatchDictionaryBody,
    type PatchOrganisationBody,
    type PatchProjectBody,
    type VersionQuery,
} from './catalog-reference.schemas';
import { editorOf } from './editor-of';

const errorResponse = (status: HttpStatus, description: string): MethodDecorator =>
    ApiResponse({ status, description, type: ApiErrorResponse });

const unauthorized = errorResponse(HttpStatus.UNAUTHORIZED, 'Missing or invalid access token');
const forbidden = errorResponse(
    HttpStatus.FORBIDDEN,
    'CATALOG_EDIT_FORBIDDEN: нет права catalog.edit',
);
const badRequest = errorResponse(
    HttpStatus.BAD_REQUEST,
    'Неверное тело/параметры; CATALOG_EDIT_VALIDATION с fieldErrors',
);
const notFound = errorResponse(HttpStatus.NOT_FOUND, 'CATALOG_ENTITY_NOT_FOUND');
const conflict = errorResponse(
    HttpStatus.CONFLICT,
    'CATALOG_EDIT_CONFLICT / CATALOG_EDIT_DUPLICATE / CATALOG_ENTITY_IN_USE (usageCount)',
);

const pipe = <T extends Parameters<typeof zodToOpenApi>[0]>(schema: T): ZodValidationPipe<T> =>
    new ZodValidationPipe(schema);

/** `program-levels` и т.п. -> вид справочника; неизвестный - 404. */
class DictionaryKindPipe implements PipeTransform<string, DictionaryKind> {
    transform(slug: string): DictionaryKind {
        if (!Object.hasOwn(DICTIONARY_SLUGS, slug)) {
            throw new CatalogEntityNotFoundError('справочник', slug);
        }
        return DICTIONARY_SLUGS[slug];
    }
}

const dictionaryPipe = new DictionaryKindPipe();

const dictionaryParam = ApiParam({
    name: 'dictionary',
    enum: Object.keys(DICTIONARY_SLUGS),
});

/** Организации, проекты «Квалификация», справочники и оценка затронутых записей (D9, D15). */
@ApiTags('catalog-editor')
@ApiBearerAuth()
@Controller('catalog/editor')
@UseFilters(CatalogEditorExceptionFilter)
export class CatalogReferenceController {
    constructor(
        private readonly organisations: ManageOrganisationsUseCase,
        private readonly projects: ManageQualificationProjectsUseCase,
        private readonly dictionaries: ManageDictionariesUseCase,
        private readonly dictionariesList: GetCatalogDictionariesUseCase,
        private readonly impactOf: GetEditImpactUseCase,
    ) {}

    // ---- организации ----

    @Get('organisations')
    @ApiOperation({ summary: 'Организации с числом программ и курсов' })
    @ApiResponse({ status: HttpStatus.OK, type: [OrganisationResponse] })
    @unauthorized
    @forbidden
    async listOrganisations(
        @CurrentUser() user: AuthenticatedUser | undefined,
    ): Promise<OrganisationResponse[]> {
        return (await this.organisations.list({ editor: editorOf(user) })).map(
            toOrganisationResponse,
        );
    }

    @Post('organisations')
    @HttpCode(HttpStatus.CREATED)
    @ApiOperation({ summary: 'Создать организацию' })
    @ApiBody({ schema: zodToOpenApi(createOrganisationBodySchema) })
    @ApiResponse({ status: HttpStatus.CREATED, type: OrganisationResponse })
    @badRequest
    @unauthorized
    @forbidden
    @conflict
    async createOrganisation(
        @CurrentUser() user: AuthenticatedUser | undefined,
        @Body(pipe(createOrganisationBodySchema)) body: CreateOrganisationBody,
    ): Promise<OrganisationResponse> {
        const view = await this.organisations.apply({
            editor: editorOf(user),
            command: { type: 'create', fields: body },
        });
        return toOrganisationResponse(this.present(view));
    }

    @Patch('organisations/:id')
    @ApiOperation({
        summary: 'Переименовать организацию (документы записей пересобираются в фоне)',
    })
    @ApiBody({ schema: zodToOpenApi(patchOrganisationBodySchema) })
    @ApiResponse({ status: HttpStatus.OK, type: OrganisationResponse })
    @badRequest
    @unauthorized
    @forbidden
    @notFound
    @conflict
    async patchOrganisation(
        @CurrentUser() user: AuthenticatedUser | undefined,
        @Param('id') id: string,
        @Body(pipe(patchOrganisationBodySchema)) body: PatchOrganisationBody,
    ): Promise<OrganisationResponse> {
        const { version, ...fields } = body;
        const view = await this.organisations.apply({
            editor: editorOf(user),
            command: { type: 'update', id, expectedVersion: version, fields },
        });
        return toOrganisationResponse(this.present(view));
    }

    @Delete('organisations/:id')
    @HttpCode(HttpStatus.NO_CONTENT)
    @ApiOperation({ summary: 'Удалить организацию без ссылок; ?version=' })
    @ApiResponse({ status: HttpStatus.NO_CONTENT })
    @badRequest
    @unauthorized
    @forbidden
    @notFound
    @conflict
    async deleteOrganisation(
        @CurrentUser() user: AuthenticatedUser | undefined,
        @Param('id') id: string,
        @Query(pipe(versionQuerySchema)) query: VersionQuery,
    ): Promise<void> {
        await this.organisations.apply({
            editor: editorOf(user),
            command: { type: 'delete', id, expectedVersion: query.version },
        });
    }

    // ---- проекты «Квалификация» ----

    @Get('qualification-projects')
    @ApiOperation({ summary: 'Проекты «Квалификация» с числом программ' })
    @ApiResponse({ status: HttpStatus.OK, type: [QualificationProjectResponse] })
    @unauthorized
    @forbidden
    async listProjects(
        @CurrentUser() user: AuthenticatedUser | undefined,
    ): Promise<QualificationProjectResponse[]> {
        return (await this.projects.list({ editor: editorOf(user) })).map(toProjectResponse);
    }

    @Post('qualification-projects')
    @HttpCode(HttpStatus.CREATED)
    @ApiOperation({ summary: 'Создать проект «Квалификация»' })
    @ApiBody({ schema: zodToOpenApi(createProjectBodySchema) })
    @ApiResponse({ status: HttpStatus.CREATED, type: QualificationProjectResponse })
    @badRequest
    @unauthorized
    @forbidden
    @conflict
    async createProject(
        @CurrentUser() user: AuthenticatedUser | undefined,
        @Body(pipe(createProjectBodySchema)) body: CreateProjectBody,
    ): Promise<QualificationProjectResponse> {
        const view = await this.projects.apply({
            editor: editorOf(user),
            command: { type: 'create', fields: body },
        });
        return toProjectResponse(this.present(view));
    }

    @Patch('qualification-projects/:id')
    @ApiOperation({ summary: 'Изменить проект «Квалификация»' })
    @ApiBody({ schema: zodToOpenApi(patchProjectBodySchema) })
    @ApiResponse({ status: HttpStatus.OK, type: QualificationProjectResponse })
    @badRequest
    @unauthorized
    @forbidden
    @notFound
    @conflict
    async patchProject(
        @CurrentUser() user: AuthenticatedUser | undefined,
        @Param('id') id: string,
        @Body(pipe(patchProjectBodySchema)) body: PatchProjectBody,
    ): Promise<QualificationProjectResponse> {
        const { version, ...fields } = body;
        const view = await this.projects.apply({
            editor: editorOf(user),
            command: { type: 'update', id, expectedVersion: version, fields },
        });
        return toProjectResponse(this.present(view));
    }

    @Delete('qualification-projects/:id')
    @HttpCode(HttpStatus.NO_CONTENT)
    @ApiOperation({ summary: 'Удалить проект без привязанных программ; ?version=' })
    @ApiResponse({ status: HttpStatus.NO_CONTENT })
    @badRequest
    @unauthorized
    @forbidden
    @notFound
    @conflict
    async deleteProject(
        @CurrentUser() user: AuthenticatedUser | undefined,
        @Param('id') id: string,
        @Query(pipe(versionQuerySchema)) query: VersionQuery,
    ): Promise<void> {
        await this.projects.apply({
            editor: editorOf(user),
            command: { type: 'delete', id, expectedVersion: query.version },
        });
    }

    // ---- справочники ----

    @Get('dictionaries')
    @ApiOperation({
        summary: 'Четыре справочника с usageCount, организации и допустимые значения перечислений',
    })
    @ApiResponse({ status: HttpStatus.OK, type: CatalogDictionariesResponse })
    @unauthorized
    @forbidden
    async readDictionaries(
        @CurrentUser() user: AuthenticatedUser | undefined,
    ): Promise<CatalogDictionariesResponse> {
        return toDictionariesResponse(
            await this.dictionariesList.execute({ editor: editorOf(user) }),
        );
    }

    @Post('dictionaries/:dictionary')
    @HttpCode(HttpStatus.CREATED)
    @dictionaryParam
    @ApiOperation({ summary: 'Добавить значение справочника' })
    @ApiBody({ schema: zodToOpenApi(createDictionaryBodySchema) })
    @ApiResponse({ status: HttpStatus.CREATED, type: DictionaryEntryResponse })
    @badRequest
    @unauthorized
    @forbidden
    @notFound
    @conflict
    async createEntry(
        @CurrentUser() user: AuthenticatedUser | undefined,
        @Param('dictionary', dictionaryPipe) dictionary: DictionaryKind,
        @Body(pipe(createDictionaryBodySchema)) body: CreateDictionaryBody,
    ): Promise<DictionaryEntryResponse> {
        const view = await this.dictionaries.apply({
            editor: editorOf(user),
            dictionary,
            command: { type: 'create', fields: body },
        });
        return toDictionaryEntryResponse(this.present(view));
    }

    @Patch('dictionaries/:dictionary/:id')
    @dictionaryParam
    @ApiOperation({ summary: 'Изменить код, название, порядок или группы значения' })
    @ApiBody({ schema: zodToOpenApi(patchDictionaryBodySchema) })
    @ApiResponse({ status: HttpStatus.OK, type: DictionaryEntryResponse })
    @badRequest
    @unauthorized
    @forbidden
    @notFound
    @conflict
    async patchEntry(
        @CurrentUser() user: AuthenticatedUser | undefined,
        @Param('dictionary', dictionaryPipe) dictionary: DictionaryKind,
        @Param('id') id: string,
        @Body(pipe(patchDictionaryBodySchema)) body: PatchDictionaryBody,
    ): Promise<DictionaryEntryResponse> {
        const { version, ...fields } = body;
        const view = await this.dictionaries.apply({
            editor: editorOf(user),
            dictionary,
            command: { type: 'update', id, expectedVersion: version, fields },
        });
        return toDictionaryEntryResponse(this.present(view));
    }

    @Delete('dictionaries/:dictionary/:id')
    @HttpCode(HttpStatus.NO_CONTENT)
    @dictionaryParam
    @ApiOperation({ summary: 'Удалить значение без ссылок; ?version=' })
    @ApiResponse({ status: HttpStatus.NO_CONTENT })
    @badRequest
    @unauthorized
    @forbidden
    @notFound
    @conflict
    async deleteEntry(
        @CurrentUser() user: AuthenticatedUser | undefined,
        @Param('dictionary', dictionaryPipe) dictionary: DictionaryKind,
        @Param('id') id: string,
        @Query(pipe(versionQuerySchema)) query: VersionQuery,
    ): Promise<void> {
        await this.dictionaries.apply({
            editor: editorOf(user),
            dictionary,
            command: { type: 'delete', id, expectedVersion: query.version },
        });
    }

    // ---- оценка затронутых записей ----

    @Get('impact')
    @ApiOperation({ summary: 'Сколько программ и курсов затронет правка сущности' })
    @ApiResponse({ status: HttpStatus.OK, type: EditImpactResponse })
    @badRequest
    @unauthorized
    @forbidden
    async impact(
        @CurrentUser() user: AuthenticatedUser | undefined,
        @Query(pipe(impactQuerySchema)) query: ImpactQuery,
    ): Promise<EditImpactResponse> {
        const { programs, courses } = await this.impactOf.execute({
            editor: editorOf(user),
            entity: query.entity,
            id: query.id,
        });
        return { programs, courses };
    }

    /** Use case возвращает `null` только для удаления; здесь всегда сущность. */
    private present<T>(view: T | null): T {
        if (view === null) throw new Error('Use case вернул null для не-удаляющей команды');
        return view;
    }
}
