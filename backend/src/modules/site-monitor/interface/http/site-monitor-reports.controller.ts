import { Controller, Get, HttpStatus, Param, Query, UnauthorizedException } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ApiErrorResponse } from '../../../../shared/http/api-error.response';
import { ZodValidationPipe } from '../../../../shared/http/zod-validation.pipe';
import { CurrentUser, type AuthenticatedUser } from '../../../auth/interface/http/decorators';
import { GetChangeCardUseCase } from '../../application/get-change-card.use-case';
import { GetReliabilityUseCase } from '../../application/get-reliability.use-case';
import { GetRunOverviewUseCase } from '../../application/get-run-overview.use-case';
import { ListAddedPagesUseCase } from '../../application/list-added-pages.use-case';
import { ListChangeCardsUseCase } from '../../application/list-change-cards.use-case';
import { ListRemovedPagesUseCase } from '../../application/list-removed-pages.use-case';
import { ListRunsUseCase } from '../../application/list-runs.use-case';
import {
    dateParamSchema,
    listAddedQuerySchema,
    listCardsQuerySchema,
    listRemovedQuerySchema,
    listRunsQuerySchema,
    type ListAddedQuery,
    type ListCardsQuery,
    type ListRemovedQuery,
    type ListRunsQuery,
} from './reports.schemas';

const errorResponse = (status: HttpStatus, description: string): MethodDecorator =>
    ApiResponse({ status, description, type: ApiErrorResponse });

const unauthorized = errorResponse(HttpStatus.UNAUTHORIZED, 'Missing or invalid access token');
const forbidden = errorResponse(HttpStatus.FORBIDDEN, 'No site_monitor.read permission');
const notFound = errorResponse(HttpStatus.NOT_FOUND, 'SITE_MONITOR_RUN_NOT_FOUND');
const badRequest = errorResponse(HttpStatus.BAD_REQUEST, 'Invalid date or query');

const dateParam = new ZodValidationPipe(dateParamSchema);

/** Чтение отчётов монитора; право `site_monitor.read` проверяют use case'ы на каждый запрос. */
@ApiTags('site-monitor')
@ApiBearerAuth()
@Controller('site-monitor')
export class SiteMonitorReportsController {
    constructor(
        private readonly listRuns: ListRunsUseCase,
        private readonly overview: GetRunOverviewUseCase,
        private readonly listCards: ListChangeCardsUseCase,
        private readonly getCard: GetChangeCardUseCase,
        private readonly listAdded: ListAddedPagesUseCase,
        private readonly listRemoved: ListRemovedPagesUseCase,
        private readonly reliability: GetReliabilityUseCase,
    ) {}

    // Маршруты `ingest/*` и `shots/*` лежат в других контроллерах и регистрируются раньше
    // `runs/:date` (порядок контроллеров в модуле); здесь все пути начинаются с `runs`.

    @Get('runs')
    @ApiOperation({ summary: 'Список опубликованных прогонов, новые первыми' })
    @badRequest
    @forbidden
    @unauthorized
    runs(
        @CurrentUser() user: AuthenticatedUser | undefined,
        @Query(new ZodValidationPipe(listRunsQuerySchema)) query: ListRunsQuery,
    ): Promise<unknown> {
        return this.listRuns.execute({ userId: requireUserId(user), ...defined(query) });
    }

    @Get('runs/:date')
    @ApiOperation({ summary: 'Отчёт за день: счётчики, метки, разделы' })
    @badRequest
    @forbidden
    @notFound
    @unauthorized
    run(
        @CurrentUser() user: AuthenticatedUser | undefined,
        @Param('date', dateParam) date: string,
    ): Promise<unknown> {
        return this.overview.execute({ userId: requireUserId(user), date });
    }

    @Get('runs/:date/cards')
    @ApiOperation({ summary: 'Карточки изменённых страниц с фильтрами и страницами' })
    @badRequest
    @forbidden
    @notFound
    @unauthorized
    cards(
        @CurrentUser() user: AuthenticatedUser | undefined,
        @Param('date', dateParam) date: string,
        @Query(new ZodValidationPipe(listCardsQuerySchema)) query: ListCardsQuery,
    ): Promise<unknown> {
        return this.listCards.execute({ userId: requireUserId(user), date, ...defined(query) });
    }

    @Get('runs/:date/cards/:cardId')
    @ApiOperation({ summary: 'Полная карточка «было / стало»' })
    @badRequest
    @forbidden
    @notFound
    @unauthorized
    card(
        @CurrentUser() user: AuthenticatedUser | undefined,
        @Param('date', dateParam) date: string,
        @Param('cardId') cardId: string,
    ): Promise<unknown> {
        return this.getCard.execute({ userId: requireUserId(user), date, cardId });
    }

    @Get('runs/:date/pages-added')
    @ApiOperation({ summary: 'Новые страницы дня' })
    @badRequest
    @forbidden
    @notFound
    @unauthorized
    pagesAdded(
        @CurrentUser() user: AuthenticatedUser | undefined,
        @Param('date', dateParam) date: string,
        @Query(new ZodValidationPipe(listAddedQuerySchema)) query: ListAddedQuery,
    ): Promise<unknown> {
        return this.listAdded.execute({ userId: requireUserId(user), date, ...defined(query) });
    }

    @Get('runs/:date/pages-removed')
    @ApiOperation({ summary: 'Удалённые страницы дня' })
    @badRequest
    @forbidden
    @notFound
    @unauthorized
    pagesRemoved(
        @CurrentUser() user: AuthenticatedUser | undefined,
        @Param('date', dateParam) date: string,
        @Query(new ZodValidationPipe(listRemovedQuerySchema)) query: ListRemovedQuery,
    ): Promise<unknown> {
        return this.listRemoved.execute({ userId: requireUserId(user), date, ...defined(query) });
    }

    @Get('runs/:date/reliability')
    @ApiOperation({ summary: 'Надёжность проверки дня' })
    @badRequest
    @forbidden
    @notFound
    @unauthorized
    reliabilityOf(
        @CurrentUser() user: AuthenticatedUser | undefined,
        @Param('date', dateParam) date: string,
    ): Promise<unknown> {
        return this.reliability.execute({ userId: requireUserId(user), date });
    }
}

/** Глобальный JwtAuthGuard всегда кладёт пользователя; здесь только сужение типа. */
function requireUserId(user: AuthenticatedUser | undefined): string {
    if (user === undefined) throw new UnauthorizedException();
    return user.id;
}

/** Убирает `undefined`-поля (exactOptionalPropertyTypes). */
function defined<T extends object>(value: T): { [K in keyof T]?: Exclude<T[K], undefined> } {
    return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as {
        [K in keyof T]?: Exclude<T[K], undefined>;
    };
}
