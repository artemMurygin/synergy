/* eslint-disable @typescript-eslint/explicit-function-return-type, @typescript-eslint/restrict-template-expressions -- двойники Google API */
import { describe, expect, it } from 'vitest';
import {
    RemoteAccessDeniedError,
    RemoteQuotaExceededError,
    RemoteServiceUnavailableError,
} from '../../../domain/errors';
import { GoogleApiClients } from '../../../infrastructure/google/google-api-clients';
import { Semaphore, withGoogleRetry } from '../../../infrastructure/google/google-retry';

const httpError = (status: number): Error =>
    Object.assign(new Error(`http ${status}`), { code: status });

function harness(maxRetries = 3) {
    const sleeps: number[] = [];
    return {
        sleeps,
        options: {
            maxRetries,
            baseDelayMs: 100,
            sleep: (ms: number) => {
                sleeps.push(ms);
                return Promise.resolve();
            },
            random: () => 0,
        },
    };
}

describe('withGoogleRetry', () => {
    it.each([429, 500, 502, 503, 504])(
        'retries %i and returns the eventual result',
        async (status) => {
            const h = harness();
            let calls = 0;
            const result = await withGoogleRetry(() => {
                calls += 1;
                return calls < 3 ? Promise.reject(httpError(status)) : Promise.resolve('ok');
            }, h.options);

            expect(result).toBe('ok');
            expect(calls).toBe(3);
            expect(h.sleeps).toHaveLength(2);
        },
    );

    it('uses exponential backoff with jitter', async () => {
        const h = harness();
        await expect(
            withGoogleRetry(() => Promise.reject(httpError(503)), h.options),
        ).rejects.toThrow();

        // random=0 -> множитель 0.5: 100*0.5, 200*0.5, 400*0.5
        expect(h.sleeps).toEqual([50, 100, 200]);
    });

    it('throws RemoteQuotaExceededError after maxRetries on 429', async () => {
        const h = harness(2);
        let calls = 0;
        await expect(
            withGoogleRetry(() => {
                calls += 1;
                return Promise.reject(httpError(429));
            }, h.options),
        ).rejects.toBeInstanceOf(RemoteQuotaExceededError);
        expect(calls).toBe(3);
    });

    it('throws RemoteServiceUnavailableError after maxRetries on 5xx', async () => {
        const h = harness(1);
        await expect(
            withGoogleRetry(() => Promise.reject(httpError(500)), h.options),
        ).rejects.toBeInstanceOf(RemoteServiceUnavailableError);
    });

    it.each([403, 404])('maps %i to RemoteAccessDeniedError without retries', async (status) => {
        const h = harness();
        let calls = 0;
        await expect(
            withGoogleRetry(() => {
                calls += 1;
                return Promise.reject(httpError(status));
            }, h.options),
        ).rejects.toBeInstanceOf(RemoteAccessDeniedError);
        expect(calls).toBe(1);
        expect(h.sleeps).toHaveLength(0);
    });

    it('403 rateLimitExceeded повторяется и даёт RemoteQuotaExceededError', async () => {
        const h = harness(2);
        let calls = 0;
        const limited = Object.assign(new Error('limit'), {
            code: 403,
            errors: [{ reason: 'userRateLimitExceeded' }],
        });
        await expect(
            withGoogleRetry(() => {
                calls += 1;
                return Promise.reject(limited);
            }, h.options),
        ).rejects.toBeInstanceOf(RemoteQuotaExceededError);
        expect(calls).toBe(3);
    });

    it('403 exportSizeLimitExceeded не маскируется под отказ в доступе', async () => {
        const h = harness();
        const big = Object.assign(new Error('big'), {
            code: 403,
            errors: [{ reason: 'exportSizeLimitExceeded' }],
        });
        const result = withGoogleRetry(() => Promise.reject(big), h.options);
        await expect(result).rejects.toBeInstanceOf(RemoteServiceUnavailableError);
        await expect(result).rejects.toThrow(/10 МБ/);
    });

    it('rethrows other errors untouched', async () => {
        const h = harness();
        const error = new Error('boom');
        await expect(withGoogleRetry(() => Promise.reject(error), h.options)).rejects.toBe(error);
        const bad = httpError(400);
        await expect(withGoogleRetry(() => Promise.reject(bad), h.options)).rejects.toBe(bad);
    });
});

describe('Semaphore', () => {
    it('limits concurrent actions to the limit', async () => {
        const semaphore = new Semaphore(4);
        let active = 0;
        let peak = 0;
        const task = async (): Promise<void> => {
            active += 1;
            peak = Math.max(peak, active);
            await new Promise((resolve) => setTimeout(resolve, 5));
            active -= 1;
        };

        await Promise.all(Array.from({ length: 12 }, () => semaphore.run(task)));

        expect(peak).toBe(4);
    });

    it('releases the slot when an action fails', async () => {
        const semaphore = new Semaphore(1);
        await expect(semaphore.run(() => Promise.reject(new Error('x')))).rejects.toThrow('x');
        await expect(semaphore.run(() => Promise.resolve(1))).resolves.toBe(1);
    });
});

describe('GoogleApiClients', () => {
    it('creates a single JWT with all four scopes', () => {
        const created: { email: string; key: string; scopes: string[] }[] = [];
        const clients = new GoogleApiClients({
            clientEmail: 'sa@x.iam',
            privateKey: 'a\\nb',
            createJwt: (params) => {
                created.push(params);
                return { getAccessToken: () => Promise.resolve({ token: 't' }) };
            },
        });

        const first = clients.auth;
        const second = clients.auth;

        expect(first).toBe(second);
        expect(created).toHaveLength(1);
        expect(created[0].key).toBe('a\nb');
        expect(created[0].scopes).toEqual([
            'https://www.googleapis.com/auth/drive',
            'https://www.googleapis.com/auth/documents',
            'https://www.googleapis.com/auth/spreadsheets',
            'https://www.googleapis.com/auth/presentations',
        ]);
    });

    it('returns the access token of the JWT', async () => {
        const clients = new GoogleApiClients({
            clientEmail: 'sa@x.iam',
            privateKey: 'k',
            createJwt: () => ({ getAccessToken: () => Promise.resolve({ token: 'tok' }) }),
        });
        await expect(clients.accessToken()).resolves.toBe('tok');
    });
});
