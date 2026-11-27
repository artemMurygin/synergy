import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import type { Readable } from 'node:stream';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ConfigService } from '@nestjs/config';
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
import { CreateRunUploadUseCase } from '../../application/create-run-upload.use-case';
import { PublishRunUseCase } from '../../application/publish-run.use-case';
import { UploadBlockShotUseCase } from '../../application/upload-block-shot.use-case';
import {
    InvalidMonitorReportError,
    InvalidShotImageError,
    RunNotFoundError,
    RunNotUploadingError,
    ShotNotExpectedError,
} from '../../domain/errors';
import { registerSiteMonitorErrorStatuses } from '../site-monitor-error-status';
import { SiteMonitorIngestController } from './site-monitor-ingest.controller';
import { SiteMonitorIngestGuard } from './site-monitor-ingest.guard';

const TOKEN = 'm'.repeat(40);
const MB = 1024 * 1024;
const RUN_ID = '0b9a7c2e-1d3f-4a5b-8c6d-7e8f90a1b2c3';
const CARD = 'd022eae1f8eebd4164ef0f87f731c28d8c46b246b79f74d741f6c9d9cbad623f';
const PNG = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.from('data'),
]);

const sample = JSON.parse(
    readFileSync(
        join(__dirname, '../../application/__fixtures__/monitor-report.sample.json'),
        'utf8',
    ),
) as Record<string, unknown>;

const silent = {
    setContext: () => undefined,
    warn: () => undefined,
    error: () => undefined,
    debug: () => undefined,
};

const createUpload = { execute: vi.fn() };
const uploadShot = { execute: vi.fn() };
const publishRun = { execute: vi.fn() };

let app: NestExpressApplication;
let base: string;
let employeeJwt: string;

beforeEach(async () => {
    registerAuthErrorStatuses();
    registerSiteMonitorErrorStatuses();
    for (const fake of [createUpload, uploadShot, publishRun]) fake.execute.mockReset();
    createUpload.execute.mockResolvedValue({
        uploadId: RUN_ID,
        date: '2026-11-26',
        expectedShots: [{ cardId: CARD, blockKey: 'changed:0', side: 'old' }],
    });
    uploadShot.execute.mockResolvedValue(undefined);
    publishRun.execute.mockResolvedValue({ uploadId: RUN_ID, date: '2026-11-26', missingShots: 0 });

    const tokens = new JwtAccessTokenService({
        secret: 's'.repeat(40),
        ttlSeconds: 900,
        clock: { now: () => new Date() },
    });
    employeeJwt = tokens.sign({ sub: 'u1', sid: 's1', mcp: false }).token;
    const moduleRef = await Test.createTestingModule({
        controllers: [SiteMonitorIngestController],
        providers: [
            SiteMonitorIngestGuard,
            { provide: ConfigService, useValue: { get: () => TOKEN } },
            { provide: CreateRunUploadUseCase, useValue: createUpload },
            { provide: UploadBlockShotUseCase, useValue: uploadShot },
            { provide: PublishRunUseCase, useValue: publishRun },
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

const auth = { authorization: `Bearer ${TOKEN}` };

function postReport(
    body: string | Buffer,
    headers: Record<string, string> = {},
): Promise<Response> {
    return fetch(`${base}/site-monitor/ingest/reports`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...auth, ...headers },
        body,
    });
}

function putShot(body: Buffer, headers: Record<string, string> = {}): Promise<Response> {
    return fetch(`${base}/site-monitor/ingest/reports/${RUN_ID}/shots/${CARD}/changed:0/old`, {
        method: 'PUT',
        headers: { 'content-type': 'image/png', ...auth, ...headers },
        body,
    });
}

const publish = (id = RUN_ID, headers: Record<string, string> = auth): Promise<Response> =>
    fetch(`${base}/site-monitor/ingest/reports/${id}/publish`, { method: 'POST', headers });

describe('POST /site-monitor/ingest/reports', () => {
    it('answers 201 with the upload plan and strips cmsOnly, programLists and cms', async () => {
        const response = await postReport(JSON.stringify(sample));
        expect(response.status).toBe(201);
        expect(await response.json()).toEqual({
            uploadId: RUN_ID,
            date: '2026-11-26',
            expectedShots: [{ cardId: CARD, blockKey: 'changed:0', side: 'old' }],
        });
        const { report } = createUpload.execute.mock.calls[0]?.[0] as {
            report: { model: Record<string, unknown> & { cards: Record<string, unknown>[] } };
        };
        expect(report.model).not.toHaveProperty('cmsOnly');
        expect(report.model).not.toHaveProperty('programLists');
        expect(report.model.cards[0]).not.toHaveProperty('cms');
        expect(report.model.cards[0]).toHaveProperty('title', 'Стоимость обучения');
    });

    it('accepts a gzip body', async () => {
        const response = await postReport(gzipSync(JSON.stringify(sample)), {
            'content-encoding': 'gzip',
        });
        expect(response.status).toBe(201);
        expect(createUpload.execute).toHaveBeenCalledOnce();
    });

    it('answers 400 SITE_MONITOR_INVALID_RUN for an unknown schemaVersion without writing', async () => {
        const response = await postReport(JSON.stringify({ ...sample, schemaVersion: 2 }));
        expect(response.status).toBe(400);
        expect(await response.json()).toMatchObject({ code: 'SITE_MONITOR_INVALID_RUN' });
        expect(createUpload.execute).not.toHaveBeenCalled();
    });

    it('names the paths of the first violating fields', async () => {
        const model = sample.model as { header: Record<string, unknown> };
        const broken = {
            ...sample,
            model: { ...model, header: { ...model.header, pages_checked: 'many' } },
        };
        const response = await postReport(JSON.stringify(broken));
        expect(response.status).toBe(400);
        const body = (await response.json()) as { code: string; message: string };
        expect(body.code).toBe('SITE_MONITOR_INVALID_RUN');
        expect(body.message).toContain('model.header.pages_checked');
        expect(createUpload.execute).not.toHaveBeenCalled();
    });

    it('maps a domain violation of the use case to 400 SITE_MONITOR_INVALID_RUN', async () => {
        createUpload.execute.mockRejectedValue(new InvalidMonitorReportError('Duplicate card id'));
        const response = await postReport(JSON.stringify(sample));
        expect(response.status).toBe(400);
        expect(await response.json()).toMatchObject({ code: 'SITE_MONITOR_INVALID_RUN' });
    });

    it('answers 413 for a body above 16 MB', async () => {
        const response = await postReport(JSON.stringify({ ...sample, pad: 'a'.repeat(17 * MB) }));
        expect(response.status).toBe(413);
        expect(createUpload.execute).not.toHaveBeenCalled();
    });

    it('answers 401 without the ingest token and for an employee JWT', async () => {
        const noToken = await fetch(`${base}/site-monitor/ingest/reports`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(sample),
        });
        expect(noToken.status).toBe(401);
        const employee = await postReport(JSON.stringify(sample), {
            authorization: `Bearer ${employeeJwt}`,
        });
        expect(employee.status).toBe(401);
        expect(createUpload.execute).not.toHaveBeenCalled();
    });
});

describe('PUT /site-monitor/ingest/reports/:uploadId/shots/:cardId/:blockKey/:side', () => {
    it('answers 204 and hands the PNG bytes to the use case', async () => {
        const response = await putShot(PNG);
        expect(response.status).toBe(204);
        const command = uploadShot.execute.mock.calls[0]?.[0] as {
            uploadId: string;
            cardKey: string;
            blockKey: string;
            side: string;
            body: Readable;
        };
        expect(command).toMatchObject({
            uploadId: RUN_ID,
            cardKey: CARD,
            blockKey: 'changed:0',
            side: 'old',
        });
        const chunks: Buffer[] = [];
        for await (const chunk of command.body) chunks.push(Buffer.from(chunk as Uint8Array));
        expect(Buffer.concat(chunks).equals(PNG)).toBe(true);
    });

    it('answers 400 when the body is not an image/png', async () => {
        const response = await putShot(PNG, { 'content-type': 'text/plain' });
        expect(response.status).toBe(400);
        expect(await response.json()).toMatchObject({ code: 'SITE_MONITOR_INVALID_SHOT_IMAGE' });
        expect(uploadShot.execute).not.toHaveBeenCalled();
    });

    it('answers 400 when the use case rejects the PNG signature', async () => {
        uploadShot.execute.mockRejectedValue(new InvalidShotImageError());
        expect((await putShot(Buffer.from('not a png'))).status).toBe(400);
    });

    it('answers 404 for an unknown run and for an unexpected shot', async () => {
        uploadShot.execute.mockRejectedValueOnce(new RunNotFoundError(RUN_ID));
        const run = await putShot(PNG);
        expect(run.status).toBe(404);
        expect(await run.json()).toMatchObject({ code: 'SITE_MONITOR_RUN_NOT_FOUND' });
        uploadShot.execute.mockRejectedValueOnce(
            new ShotNotExpectedError(CARD, 'changed:0', 'old'),
        );
        const shot = await putShot(PNG);
        expect(shot.status).toBe(404);
        expect(await shot.json()).toMatchObject({ code: 'SITE_MONITOR_SHOT_NOT_EXPECTED' });
    });

    it('answers 409 when the run is no longer uploading', async () => {
        uploadShot.execute.mockRejectedValue(new RunNotUploadingError(RUN_ID));
        const response = await putShot(PNG);
        expect(response.status).toBe(409);
        expect(await response.json()).toMatchObject({ code: 'SITE_MONITOR_RUN_NOT_UPLOADING' });
    });

    it('answers 413 for a body above 5 MB', async () => {
        expect((await putShot(Buffer.alloc(5 * MB + 1, 1))).status).toBe(413);
        expect(uploadShot.execute).not.toHaveBeenCalled();
    });

    it('answers 401 without the ingest token', async () => {
        const response = await putShot(PNG, { authorization: 'Bearer nope' });
        expect(response.status).toBe(401);
    });
});

describe('POST /site-monitor/ingest/reports/:uploadId/publish', () => {
    it('answers 200 with the publish summary', async () => {
        const response = await publish();
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({
            uploadId: RUN_ID,
            date: '2026-11-26',
            missingShots: 0,
        });
        expect(publishRun.execute).toHaveBeenCalledWith({ uploadId: RUN_ID });
    });

    it('answers 404 for an unknown run, also for a malformed id', async () => {
        publishRun.execute.mockRejectedValue(new RunNotFoundError(RUN_ID));
        expect((await publish()).status).toBe(404);
        publishRun.execute.mockClear();
        expect((await publish('not-a-uuid')).status).toBe(404);
        expect(publishRun.execute).not.toHaveBeenCalled();
    });

    it('answers 409 for a superseded run', async () => {
        publishRun.execute.mockRejectedValue(new RunNotUploadingError(RUN_ID));
        const response = await publish();
        expect(response.status).toBe(409);
        expect(await response.json()).toMatchObject({ code: 'SITE_MONITOR_RUN_NOT_UPLOADING' });
    });

    it('answers 401 without the ingest token', async () => {
        expect((await publish(RUN_ID, {})).status).toBe(401);
    });
});
