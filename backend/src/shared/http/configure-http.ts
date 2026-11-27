import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { json, raw } from 'express';
import { isOriginAllowed } from './origin-matcher';

export interface HttpOptions {
    allowedOrigins: readonly string[];
    /** Express `trust proxy` value: `true`, a hop count or a subnet list. */
    trustProxy?: string;
    /** Max JSON body size (the Express default of 100kb is too small for a long chat). */
    jsonBodyLimit?: string;
    /** Лимиты приёма отчётов монитора (`/site-monitor/ingest`); по умолчанию 16mb / 5mb. */
    ingestJsonLimit?: string;
    ingestPngLimit?: string;
}

export const DEFAULT_JSON_BODY_LIMIT = '2mb';

/** Приём отчётов монитора: большое (в том числе gzip) JSON-тело и PNG-снимки блоков. */
export const SITE_MONITOR_INGEST_PREFIX = '/site-monitor/ingest';
export const SITE_MONITOR_INGEST_JSON_LIMIT = '16mb';
export const SITE_MONITOR_INGEST_PNG_LIMIT = '5mb';

export function parseTrustProxy(raw: string | undefined): boolean | number | string | undefined {
    const value = raw?.trim() ?? '';
    if (value === '') return undefined;
    if (value === 'true') return true;
    if (value === 'false') return false;
    return /^\d+$/.test(value) ? Number(value) : value;
}

export function configureHttp(app: NestExpressApplication, options: HttpOptions): void {
    const trustProxy = parseTrustProxy(options.trustProxy);
    if (trustProxy !== undefined) app.set('trust proxy', trustProxy);
    // Раньше глобального парсера: уже разобранное тело он пропускает, а лимит остаётся общим.
    app.use(
        SITE_MONITOR_INGEST_PREFIX,
        json({ limit: options.ingestJsonLimit ?? SITE_MONITOR_INGEST_JSON_LIMIT, inflate: true }),
        raw({ type: 'image/png', limit: options.ingestPngLimit ?? SITE_MONITOR_INGEST_PNG_LIMIT }),
    );
    app.useBodyParser('json', { limit: options.jsonBodyLimit ?? DEFAULT_JSON_BODY_LIMIT });
    app.use(cookieParser());
    app.enableCors({
        origin: (origin, callback) => {
            callback(null, origin === undefined || isOriginAllowed(origin, options.allowedOrigins));
        },
        credentials: true,
        allowedHeaders: ['Authorization', 'Content-Type', 'X-Client-Type', 'X-Client-App'],
        exposedHeaders: ['Retry-After'],
    });
}
