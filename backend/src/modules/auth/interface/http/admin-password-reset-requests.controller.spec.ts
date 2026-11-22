import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ListOpenPasswordResetRequestsUseCase } from '../../application/list-open-password-reset-requests.use-case';
import { RejectPasswordResetRequestUseCase } from '../../application/reject-password-reset-request.use-case';
import {
    PasswordResetRequestClosedError,
    PasswordResetRequestNotFoundError,
} from '../../domain/errors';
import type { PasswordResetRequestView } from '../../domain/password-reset-request-view';
import { AdminPasswordResetRequestsController } from './admin-password-reset-requests.controller';
import {
    ADMIN_USER_ID,
    type AdminHttpFixture,
    startAdminHttpFixture,
} from './testing/admin-http-fixture';

const useCases = {
    list: { execute: vi.fn() },
    reject: { execute: vi.fn() },
};

const ID = randomUUID();
const EMPLOYEE_ID = randomUUID();
const CREATED = new Date('2026-11-06T10:00:00.000Z');
const REPEATED = new Date('2026-11-07T09:00:00.000Z');

function requestView(overrides: Partial<PasswordResetRequestView> = {}): PasswordResetRequestView {
    return {
        id: ID,
        status: 'open',
        employee: {
            id: EMPLOYEE_ID,
            login: 'ivanov',
            fullName: 'Иванов Иван',
            department: { id: 'dev', name: 'Разработка' },
        },
        comment: 'Забыл пароль',
        createdAt: CREATED,
        lastRequestedAt: REPEATED,
        closedAt: null,
        ...overrides,
    };
}

describe('AdminPasswordResetRequestsController', () => {
    let fixture: AdminHttpFixture;

    beforeAll(async () => {
        fixture = await startAdminHttpFixture({
            controllers: [AdminPasswordResetRequestsController],
            providers: [
                { provide: ListOpenPasswordResetRequestsUseCase, useValue: useCases.list },
                { provide: RejectPasswordResetRequestUseCase, useValue: useCases.reject },
            ],
        });
    });

    afterAll(async () => {
        await fixture.app.close();
    });

    beforeEach(() => {
        vi.resetAllMocks();
        useCases.list.execute.mockResolvedValue({
            items: [requestView()],
            total: 1,
            limit: 20,
            page: 0,
        });
        useCases.reject.execute.mockResolvedValue(
            requestView({ status: 'rejected', closedAt: REPEATED }),
        );
    });

    const call = (
        method: string,
        path: string,
        headers: Record<string, string> = fixture.bearer(),
    ): Promise<Response> =>
        fetch(`${fixture.base}/admin/password-reset-requests${path}`, { method, headers });

    describe('access', () => {
        const routes: [string, string][] = [
            ['GET', ''],
            ['POST', `/${ID}/reject`],
        ];

        it.each(routes)('%s %s answers 403 to a non-admin', async (method, path) => {
            const res = await call(method, path, fixture.bearer({ roles: ['developer'] }));
            expect(res.status).toBe(403);
            expect(useCases.list.execute).not.toHaveBeenCalled();
            expect(useCases.reject.execute).not.toHaveBeenCalled();
        });

        it.each(routes)('%s %s answers 401 without a token', async (method, path) => {
            expect((await call(method, path, {})).status).toBe(401);
        });
    });

    describe('GET /', () => {
        it('returns the page with the explicit request shape', async () => {
            const res = await call('GET', '');

            expect(res.status).toBe(200);
            expect(await res.json()).toEqual({
                items: [
                    {
                        id: ID,
                        employee: {
                            id: EMPLOYEE_ID,
                            login: 'ivanov',
                            fullName: 'Иванов Иван',
                            department: { id: 'dev', name: 'Разработка' },
                        },
                        comment: 'Забыл пароль',
                        createdAt: '2026-11-06T10:00:00.000Z',
                        lastRequestedAt: '2026-11-07T09:00:00.000Z',
                    },
                ],
                total: 1,
                limit: 20,
                page: 0,
            });
            expect(useCases.list.execute).toHaveBeenCalledWith({ limit: 20, page: 0 });
        });

        it('passes paging and the employee filter', async () => {
            await call('GET', `?limit=5&page=2&employeeId=${EMPLOYEE_ID}`);
            expect(useCases.list.execute).toHaveBeenCalledWith({
                limit: 5,
                page: 2,
                employeeId: EMPLOYEE_ID,
            });
        });

        it.each([
            ['limit=0', 'limit=0'],
            ['page=-1', 'page=-1'],
            ['employeeId=abc', 'employeeId=abc'],
        ])('answers 400 for %s', async (_name, query) => {
            const res = await call('GET', `?${query}`);
            expect(res.status).toBe(400);
            expect(useCases.list.execute).not.toHaveBeenCalled();
        });

        it('returns a comment with markup as a plain string, as is', async () => {
            const comment = '<script>alert(1)</script>';
            useCases.list.execute.mockResolvedValue({
                items: [requestView({ comment })],
                total: 1,
                limit: 20,
                page: 0,
            });
            const body = (await (await call('GET', '')).json()) as {
                items: { comment: string }[];
            };
            expect(body.items[0]?.comment).toBe(comment);
        });
    });

    describe('POST /:id/reject', () => {
        it('rejects the request on behalf of the current admin', async () => {
            const res = await call('POST', `/${ID}/reject`);

            expect(res.status).toBe(200);
            expect(await res.json()).toMatchObject({
                id: ID,
                status: 'rejected',
                closedAt: '2026-11-07T09:00:00.000Z',
            });
            expect(useCases.reject.execute).toHaveBeenCalledWith({
                actorId: ADMIN_USER_ID,
                requestId: ID,
            });
        });

        it('answers 400 for a malformed id', async () => {
            expect((await call('POST', '/abc/reject')).status).toBe(400);
        });

        it('answers 409 PASSWORD_RESET_REQUEST_CLOSED for a closed request', async () => {
            useCases.reject.execute.mockRejectedValue(new PasswordResetRequestClosedError());
            const res = await call('POST', `/${ID}/reject`);
            expect(res.status).toBe(409);
            expect(await res.json()).toMatchObject({ code: 'PASSWORD_RESET_REQUEST_CLOSED' });
        });

        it('answers 404 PASSWORD_RESET_REQUEST_NOT_FOUND for an unknown request', async () => {
            useCases.reject.execute.mockRejectedValue(new PasswordResetRequestNotFoundError());
            const res = await call('POST', `/${ID}/reject`);
            expect(res.status).toBe(404);
            expect(await res.json()).toMatchObject({ code: 'PASSWORD_RESET_REQUEST_NOT_FOUND' });
        });
    });
});
