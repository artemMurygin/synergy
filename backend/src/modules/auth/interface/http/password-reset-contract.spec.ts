import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { EmployeeView } from '../../domain/employee-view';
import type { PasswordResetRequestView } from '../../domain/password-reset-request-view';
import { toEmployeeResponse, toPasswordResetRequestResponse } from './admin.schemas';

// Контракт фронт—бэк для сброса пароля: фикстура лежит в портале (UPDATE_CONTRACT=1 перезаписывает),
// портал разбирает её своими Zod-схемами.
const FILE = resolve(process.cwd(), '../portal/src/test/contract/password-reset-responses.json');

const CREATED = new Date('2026-11-06T10:00:00.000Z');
const REPEATED = new Date('2026-11-07T09:00:00.000Z');
const CLOSED = new Date('2026-11-08T12:30:00.000Z');

function request(overrides: Partial<PasswordResetRequestView> = {}): PasswordResetRequestView {
    return {
        id: '6b1f3a52-0c1e-4c33-9a57-2f4f4e1b0a01',
        status: 'open',
        employee: {
            id: '0d9a6f0e-5d52-4d3b-8f0a-7a1c2b3d4e01',
            login: 'ivanov',
            fullName: 'Иванов Иван Иванович',
            department: { id: 'dev', name: 'Разработка' },
        },
        comment: 'Забыл пароль,\nпомогите',
        createdAt: CREATED,
        lastRequestedAt: CREATED,
        closedAt: null,
        ...overrides,
    };
}

const withoutComment = request({
    id: '6b1f3a52-0c1e-4c33-9a57-2f4f4e1b0a02',
    employee: {
        id: '0d9a6f0e-5d52-4d3b-8f0a-7a1c2b3d4e02',
        login: 'petrov',
        fullName: 'Петров Пётр',
        department: null,
    },
    comment: null,
    lastRequestedAt: REPEATED,
});

const employee: EmployeeView = {
    id: '0d9a6f0e-5d52-4d3b-8f0a-7a1c2b3d4e01',
    login: 'ivanov',
    isActive: true,
    mustChangePassword: true,
    fullName: 'Иванов Иван Иванович',
    lastName: 'Иванов',
    firstName: 'Иван',
    middleName: 'Иванович',
    position: 'Разработчик',
    email: 'ivanov@example.com',
    scrmEmployeeId: null,
    department: { id: 'dev', name: 'Разработка' },
    roles: [{ id: 'f1d2d2f9-24e1-4f6a-9a8c-4a52f3a5b7c1', name: 'Разработчик' }],
    managerId: null,
    manager: null,
};

const actual = JSON.parse(
    JSON.stringify({
        accepted: { status: 'accepted' },
        list: {
            items: [request(), withoutComment].map((view) => toPasswordResetRequestResponse(view)),
            total: 2,
            limit: 20,
            page: 0,
        },
        emptyList: { items: [], total: 0, limit: 20, page: 0 },
        rejected: toPasswordResetRequestResponse(
            request({ status: 'rejected', closedAt: CLOSED }),
            { withStatus: true },
        ),
        reset: { employee: toEmployeeResponse(employee), temporaryPassword: 'Temp-Pass-1x' },
    }),
) as Record<string, unknown>;

if (process.env.UPDATE_CONTRACT === '1') {
    writeFileSync(FILE, `${JSON.stringify(actual, null, 2)}\n`);
}

describe('password reset contract fixture', () => {
    it('portal fixture equals the real backend responses', () => {
        expect(existsSync(FILE)).toBe(true);
        expect(JSON.parse(readFileSync(FILE, 'utf8'))).toEqual(actual);
    });

    it('covers a request with and without comment and department', () => {
        const { items } = actual.list as {
            items: {
                comment: string | null;
                employee: { department: unknown };
                createdAt: string;
                lastRequestedAt: string;
            }[];
        };
        expect(items[0]?.comment).not.toBeNull();
        expect(items[0]?.employee.department).not.toBeNull();
        expect(items[1]?.comment).toBeNull();
        expect(items[1]?.employee.department).toBeNull();
        expect(items[1]?.lastRequestedAt).not.toBe(items[1]?.createdAt);
    });

    it('the reject response carries the status and the close time', () => {
        expect(actual.rejected).toMatchObject({
            status: 'rejected',
            closedAt: CLOSED.toISOString(),
        });
    });

    it('the reset response has the shape of the employee creation', () => {
        expect(Object.keys(actual.reset as object)).toEqual(['employee', 'temporaryPassword']);
    });
});
