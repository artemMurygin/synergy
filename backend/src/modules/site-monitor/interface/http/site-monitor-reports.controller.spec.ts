import type { NestExpressApplication } from '@nestjs/platform-express';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { PinoLogger } from 'nestjs-pino';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RequestContextMiddleware } from '../../../../shared/context/request-context.middleware';
import { configureHttp } from '../../../../shared/http/configure-http';
import { HttpExceptionFilter } from '../../../../shared/http/http-exception.filter';
import { AccessTokenService } from '../../../auth/domain/ports/access-token-service.port';
import { JwtAccessTokenService } from '../../../auth/infrastructure/jwt-access-token.service';
import { registerAuthErrorStatuses } from '../../../auth/interface/auth-error-status';
import { JwtAuthGuard } from '../../../auth/interface/http/jwt-auth.guard';
import { SiteMonitorAccessDeniedError } from '../../application/errors';
import { GetChangeCardUseCase } from '../../application/get-change-card.use-case';
import { GetReliabilityUseCase } from '../../application/get-reliability.use-case';
import { GetRunOverviewUseCase } from '../../application/get-run-overview.use-case';
import { ListAddedPagesUseCase } from '../../application/list-added-pages.use-case';
import { ListChangeCardsUseCase } from '../../application/list-change-cards.use-case';
import { ListRemovedPagesUseCase } from '../../application/list-removed-pages.use-case';
import { ListRunsUseCase } from '../../application/list-runs.use-case';
import { CardNotFoundError, RunNotFoundError } from '../../domain/errors';
import { ChangeTag } from '../../domain/change-tag';
import { ArgumentInvalidError } from '../../../../shared/errors';
import { registerSiteMonitorErrorStatuses } from '../site-monitor-error-status';
import { SiteMonitorReportsController } from './site-monitor-reports.controller';

const silent = {
    setContext: () => undefined,
    warn: () => undefined,
    error: () => undefined,
    debug: () => undefined,
};

const fakes = {
    runs: { execute: vi.fn() },
    overview: { execute: vi.fn() },
    cards: { execute: vi.fn() },
    card: { execute: vi.fn() },
    added: { execute: vi.fn() },
    removed: { execute: vi.fn() },
    reliability: { execute: vi.fn() },
};

let app: NestExpressApplication;
let base: string;
let jwt: string;

beforeEach(async () => {
    registerAuthErrorStatuses();
    registerSiteMonitorErrorStatuses();
    for (const fake of Object.values(fakes)) fake.execute.mockReset().mockResolvedValue({ ok: 1 });
    const tokens = new JwtAccessTokenService({
        secret: 's'.repeat(40),
        ttlSeconds: 900,
        clock: { now: () => new Date() },
    });
    jwt = tokens.sign({ sub: 'u1', sid: 's1', mcp: false }).token;
    const moduleRef = await Test.createTestingModule({
        controllers: [SiteMonitorReportsController],
        providers: [
            { provide: ListRunsUseCase, useValue: fakes.runs },
            { provide: GetRunOverviewUseCase, useValue: fakes.overview },
            { provide: ListChangeCardsUseCase, useValue: fakes.cards },
            { provide: GetChangeCardUseCase, useValue: fakes.card },
            { provide: ListAddedPagesUseCase, useValue: fakes.added },
            { provide: ListRemovedPagesUseCase, useValue: fakes.removed },
            { provide: GetReliabilityUseCase, useValue: fakes.reliability },
            { provide: AccessTokenService, useValue: tokens },
            { provide: APP_GUARD, useClass: JwtAuthGuard },
            { provide: APP_FILTER, useClass: HttpExceptionFilter },
            { provide: PinoLogger, useValue: silent },
        ],
    }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    app.use(new RequestContextMiddleware().use.bind(new RequestContextMiddleware()));
    configureHttp(app, { allowedOrigins: [] });
    await app.listen(0);
    base = (await app.getUrl()).replace('[::1]', 'localhost');
});

afterEach(async () => {
    await app.close();
});

const get = (path: string, token: string | null = jwt): Promise<Response> =>
    fetch(`${base}/site-monitor${path}`, {
        headers: token === null ? {} : { authorization: `Bearer ${token}` },
    });

describe('access', () => {
    const paths = [
        '/runs',
        '/runs/latest',
        '/runs/2026-11-26/cards',
        '/runs/2026-11-26/cards/abc',
        '/runs/2026-11-26/pages-added',
        '/runs/2026-11-26/pages-removed',
        '/runs/2026-11-26/reliability',
    ];

    it.each(paths)('GET %s answers 401 without a token', async (path) => {
        expect((await get(path, null)).status).toBe(401);
    });

    it('answers 403 when the user lacks site_monitor.read', async () => {
        fakes.overview.execute.mockRejectedValue(new SiteMonitorAccessDeniedError());
        const response = await get('/runs/2026-11-26');
        expect(response.status).toBe(403);
        expect(((await response.json()) as { code: string }).code).toBe(
            'SITE_MONITOR_ACCESS_DENIED',
        );
    });

    it('passes the authenticated user id to the use case', async () => {
        await get('/runs/latest');
        expect(fakes.overview.execute).toHaveBeenCalledWith({ userId: 'u1', date: 'latest' });
    });
});

describe('GET /runs', () => {
    it('passes limit and before as typed values', async () => {
        const response = await get('/runs?limit=10&before=2026-11-20');
        expect(response.status).toBe(200);
        expect(fakes.runs.execute).toHaveBeenCalledWith({
            userId: 'u1',
            limit: 10,
            before: '2026-11-20',
        });
    });

    it('omits absent parameters', async () => {
        await get('/runs');
        expect(fakes.runs.execute).toHaveBeenCalledWith({ userId: 'u1' });
    });

    it.each(['limit=abc', 'before=yesterday', 'foo=1'])('answers 400 for %s', async (query) => {
        expect((await get(`/runs?${query}`)).status).toBe(400);
    });
});

describe('GET /runs/:date', () => {
    it('answers 404 when the day is not published', async () => {
        fakes.overview.execute.mockRejectedValue(new RunNotFoundError('latest'));
        const response = await get('/runs/latest');
        expect(response.status).toBe(404);
        expect(((await response.json()) as { code: string }).code).toBe(
            'SITE_MONITOR_RUN_NOT_FOUND',
        );
    });

    it.each(['26-11-2026', 'today', '2026-1-1'])('answers 400 for date %s', async (date) => {
        expect((await get(`/runs/${date}`)).status).toBe(400);
        expect(fakes.overview.execute).not.toHaveBeenCalled();
    });

    it('answers 400 when the use case rejects an impossible date', async () => {
        fakes.overview.execute.mockRejectedValue(new ArgumentInvalidError('bad date'));
        expect((await get('/runs/2026-13-45')).status).toBe(400);
    });
});

describe('GET /runs/:date/cards', () => {
    it('parses repeated tags, filters and paging', async () => {
        const tag = encodeURIComponent('новый контент');
        const other = encodeURIComponent('изменён текст');
        const response = await get(
            `/runs/2026-11-26/cards?tags=${tag}&tags=${other}&substantive=true&section=%2Fabout&q=%D0%B0%D0%B1&page=2&pageSize=50`,
        );
        expect(response.status).toBe(200);
        expect(fakes.cards.execute).toHaveBeenCalledWith({
            userId: 'u1',
            date: '2026-11-26',
            tags: ['новый контент', 'изменён текст'],
            substantive: true,
            section: '/about',
            q: 'аб',
            page: 2,
            pageSize: 50,
        });
    });

    it('wraps a single tag into an array', async () => {
        await get(`/runs/2026-11-26/cards?tags=${encodeURIComponent('техническое')}`);
        expect(fakes.cards.execute).toHaveBeenCalledWith({
            userId: 'u1',
            date: '2026-11-26',
            tags: ['техническое'],
        });
    });

    it.each(['substantive=maybe', 'page=x', 'pageSize=-1', 'unknown=1'])(
        'answers 400 for %s',
        async (query) => {
            expect((await get(`/runs/2026-11-26/cards?${query}`)).status).toBe(400);
        },
    );

    it('answers 400 for an unknown tag rejected by the use case', async () => {
        fakes.cards.execute.mockImplementation(() => {
            ChangeTag.parse('nope');
        });
        expect((await get('/runs/2026-11-26/cards?tags=nope')).status).toBe(400);
    });
});

describe('GET /runs/:date/cards/:cardId', () => {
    it('answers 404 for an unknown card', async () => {
        fakes.card.execute.mockRejectedValue(new CardNotFoundError('x'));
        const response = await get('/runs/2026-11-26/cards/x');
        expect(response.status).toBe(404);
        expect(((await response.json()) as { code: string }).code).toBe(
            'SITE_MONITOR_CARD_NOT_FOUND',
        );
    });

    it('passes the card id', async () => {
        await get('/runs/latest/cards/abc123');
        expect(fakes.card.execute).toHaveBeenCalledWith({
            userId: 'u1',
            date: 'latest',
            cardId: 'abc123',
        });
    });
});

describe('pages-added / pages-removed / reliability', () => {
    it('forwards filters of pages-added', async () => {
        await get('/runs/2026-11-26/pages-added?section=%2Fnews&q=ab');
        expect(fakes.added.execute).toHaveBeenCalledWith({
            userId: 'u1',
            date: '2026-11-26',
            section: '/news',
            q: 'ab',
        });
    });

    it('forwards filters of pages-removed including reason', async () => {
        await get('/runs/2026-11-26/pages-removed?reason=http_404');
        expect(fakes.removed.execute).toHaveBeenCalledWith({
            userId: 'u1',
            date: '2026-11-26',
            reason: 'http_404',
        });
    });

    it('rejects unknown query parameters with 400', async () => {
        expect((await get('/runs/2026-11-26/pages-added?foo=1')).status).toBe(400);
        expect((await get('/runs/2026-11-26/pages-removed?foo=1')).status).toBe(400);
    });

    it('answers reliability with the use case result', async () => {
        const response = await get('/runs/2026-11-26/reliability');
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ ok: 1 });
        expect(fakes.reliability.execute).toHaveBeenCalledWith({
            userId: 'u1',
            date: '2026-11-26',
        });
    });
});
