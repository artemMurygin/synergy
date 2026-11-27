import { gzipSync } from 'node:zlib';
import { Body, Controller, Get, Post, Put, Req } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { Request } from 'express';
import { afterEach, describe, expect, it } from 'vitest';
import { configureHttp, parseTrustProxy } from './configure-http';

const ORIGIN = 'chrome-extension://abc';

@Controller('probe')
class ProbeController {
    @Post()
    echo(@Body() body: { text?: string }): { length: number } {
        return { length: body.text?.length ?? 0 };
    }

    @Get()
    read(@Req() request: Request): { cookies: unknown; ip: string | undefined } {
        return { cookies: request.cookies, ip: request.ip };
    }
}

@Controller('site-monitor/ingest')
class IngestProbeController {
    @Post('json')
    json(@Body() body: { text?: string }): { length: number } {
        return { length: body.text?.length ?? 0 };
    }

    @Put('png')
    png(@Body() body: unknown): { isBuffer: boolean; length: number } {
        return Buffer.isBuffer(body)
            ? { isBuffer: true, length: body.length }
            : { isBuffer: false, length: 0 };
    }
}

let app: NestExpressApplication | undefined;

async function start(options: Parameters<typeof configureHttp>[1]): Promise<string> {
    const moduleRef = await Test.createTestingModule({
        controllers: [ProbeController, IngestProbeController],
    }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureHttp(app, options);
    await app.listen(0);
    return (await app.getUrl()).replace('[::1]', 'localhost');
}

afterEach(async () => {
    await app?.close();
    app = undefined;
});

describe('configureHttp', () => {
    const post = (base: string, text: string): Promise<Response> =>
        fetch(`${base}/probe`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ text }),
        });

    it('accepts a JSON body above the Express default of 100kb', async () => {
        const base = await start({ allowedOrigins: [] });
        const response = await post(base, 'a'.repeat(150_000));
        expect(response.status).toBe(201);
    });

    it('accepts the longest agent guide: 50 000 Cyrillic characters with line breaks', async () => {
        const base = await start({ allowedOrigins: [] });
        const guide = 'Инструкция\n'.repeat(50_000 / 11).padEnd(50_000, 'я');
        const response = await post(base, guide);
        expect(response.status).toBe(201);
        expect(await response.json()).toEqual({ length: 50_000 });
    });

    it('answers the preflight of any extension for a scheme wildcard', async () => {
        const base = await start({ allowedOrigins: ['chrome-extension://*'] });
        const response = await fetch(`${base}/probe`, {
            method: 'OPTIONS',
            headers: { origin: 'chrome-extension://zzz', 'access-control-request-method': 'POST' },
        });
        expect(response.headers.get('access-control-allow-origin')).toBe('chrome-extension://zzz');
        expect(response.headers.get('access-control-allow-credentials')).toBe('true');
    });

    it('does not answer a web origin for a scheme wildcard', async () => {
        const base = await start({ allowedOrigins: ['chrome-extension://*'] });
        const response = await fetch(`${base}/probe`, {
            method: 'OPTIONS',
            headers: { origin: 'https://evil.example', 'access-control-request-method': 'POST' },
        });
        expect(response.headers.get('access-control-allow-origin')).toBeNull();
    });

    it('parses cookies', async () => {
        const base = await start({ allowedOrigins: [ORIGIN] });
        const response = await fetch(`${base}/probe`, { headers: { cookie: 'mh_refresh=abc' } });
        expect(await response.json()).toMatchObject({ cookies: { mh_refresh: 'abc' } });
    });

    it('answers the preflight of an allowed origin with credentials', async () => {
        const base = await start({ allowedOrigins: [ORIGIN] });
        const response = await fetch(`${base}/probe`, {
            method: 'OPTIONS',
            headers: {
                origin: ORIGIN,
                'access-control-request-method': 'POST',
                'access-control-request-headers': 'authorization,content-type,x-client-type',
            },
        });
        expect(response.headers.get('access-control-allow-origin')).toBe(ORIGIN);
        expect(response.headers.get('access-control-allow-credentials')).toBe('true');
        expect(response.headers.get('access-control-allow-headers')?.toLowerCase()).toContain(
            'authorization',
        );
    });

    it('allows the X-Client-App header in the preflight', async () => {
        const base = await start({ allowedOrigins: [ORIGIN] });
        const response = await fetch(`${base}/probe`, {
            method: 'OPTIONS',
            headers: {
                origin: ORIGIN,
                'access-control-request-method': 'POST',
                'access-control-request-headers': 'authorization,content-type,x-client-app',
            },
        });
        expect(response.headers.get('access-control-allow-headers')?.toLowerCase()).toContain(
            'x-client-app',
        );
    });

    it('exposes Retry-After and does not allow a foreign origin', async () => {
        const base = await start({ allowedOrigins: [ORIGIN] });
        const allowed = await fetch(`${base}/probe`, { headers: { origin: ORIGIN } });
        expect(allowed.headers.get('access-control-expose-headers')).toContain('Retry-After');
        const foreign = await fetch(`${base}/probe`, {
            headers: { origin: 'https://evil.example' },
        });
        expect(foreign.headers.get('access-control-allow-origin')).toBeNull();
    });

    it('takes the client address from X-Forwarded-For only when the proxy is trusted', async () => {
        const headers = { 'x-forwarded-for': '203.0.113.7' };
        const trusted = await start({ allowedOrigins: [], trustProxy: '1' });
        expect(await (await fetch(`${trusted}/probe`, { headers })).json()).toMatchObject({
            ip: '203.0.113.7',
        });
        await app?.close();

        const untrusted = await start({ allowedOrigins: [] });
        const body = (await (await fetch(`${untrusted}/probe`, { headers })).json()) as {
            ip: string;
        };
        expect(body.ip).not.toBe('203.0.113.7');
    });
});

describe('configureHttp: site-monitor ingest parsers', () => {
    const MB = 1024 * 1024;
    const json = (
        base: string,
        path: string,
        body: string | Buffer,
        headers = {},
    ): Promise<Response> =>
        fetch(`${base}${path}`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', ...headers },
            body,
        });

    it('accepts a 10 MB JSON body under the ingest prefix', async () => {
        const base = await start({ allowedOrigins: [] });
        const response = await json(
            base,
            '/site-monitor/ingest/json',
            JSON.stringify({ text: 'a'.repeat(10 * MB) }),
        );
        expect(response.status).toBe(201);
        expect(await response.json()).toEqual({ length: 10 * MB });
    });

    it('accepts a gzip body that inflates to 10 MB', async () => {
        const base = await start({ allowedOrigins: [] });
        const body = gzipSync(JSON.stringify({ text: 'a'.repeat(10 * MB) }));
        const response = await json(base, '/site-monitor/ingest/json', body, {
            'content-encoding': 'gzip',
        });
        expect(response.status).toBe(201);
        expect(await response.json()).toEqual({ length: 10 * MB });
    });

    it('rejects a body above 16 MB with 413, also when gzipped', async () => {
        const base = await start({ allowedOrigins: [] });
        const text = JSON.stringify({ text: 'a'.repeat(17 * MB) });
        expect((await json(base, '/site-monitor/ingest/json', text)).status).toBe(413);
        const gzipped = await json(base, '/site-monitor/ingest/json', gzipSync(text), {
            'content-encoding': 'gzip',
        });
        expect(gzipped.status).toBe(413);
    });

    it('keeps the global JSON limit outside the ingest prefix', async () => {
        const base = await start({ allowedOrigins: [] });
        const response = await json(base, '/probe', JSON.stringify({ text: 'a'.repeat(3 * MB) }));
        expect(response.status).toBe(413);
    });

    it('applies limits passed as options to the ingest prefix only', async () => {
        const base = await start({
            allowedOrigins: [],
            ingestJsonLimit: '1mb',
            ingestPngLimit: '1mb',
        });
        const post = (path: string, size: number): Promise<Response> =>
            json(base, path, JSON.stringify({ text: 'a'.repeat(size) }));
        expect((await post('/site-monitor/ingest/json', MB / 2)).status).toBe(201);
        expect((await post('/site-monitor/ingest/json', 2 * MB)).status).toBe(413);
        // за пределами префикса остаётся глобальный лимит 2 МБ
        expect((await post('/probe', MB + MB / 2)).status).not.toBe(413);
        const png = await fetch(`${base}/site-monitor/ingest/png`, {
            method: 'PUT',
            headers: { 'content-type': 'image/png' },
            body: Buffer.alloc(MB + 1, 1),
        });
        expect(png.status).toBe(413);
    });

    it('reads a raw image/png body up to 5 MB as a Buffer', async () => {
        const base = await start({ allowedOrigins: [] });
        const put = (size: number): Promise<Response> =>
            fetch(`${base}/site-monitor/ingest/png`, {
                method: 'PUT',
                headers: { 'content-type': 'image/png' },
                body: Buffer.alloc(size, 1),
            });
        const ok = await put(4 * MB);
        expect(ok.status).toBe(200);
        expect(await ok.json()).toEqual({ isBuffer: true, length: 4 * MB });
        expect((await put(5 * MB + 1)).status).toBe(413);
    });
});

describe('parseTrustProxy', () => {
    it.each([
        [undefined, undefined],
        ['', undefined],
        ['true', true],
        ['false', false],
        ['2', 2],
        ['loopback, 10.0.0.0/8', 'loopback, 10.0.0.0/8'],
    ])('reads %j as %j', (raw, expected) => {
        expect(parseTrustProxy(raw)).toBe(expected);
    });
});
