import { describe, expect, it } from 'vitest';
import { ExportUsersUseCase } from '../../application/export-users.use-case';
import { UserTransferExportQuery } from '../../domain/ports/user-transfer-export-query.port';
import type { UserTransferSnapshot } from '../../domain/user-transfer-snapshot';

class FakeExportQuery extends UserTransferExportQuery {
    calls = 0;
    constructor(private readonly result: UserTransferSnapshot) {
        super();
    }
    snapshot(): Promise<UserTransferSnapshot> {
        this.calls += 1;
        return Promise.resolve(this.result);
    }
}

describe('ExportUsersUseCase', () => {
    it('returns the snapshot of the port as is', async () => {
        const snapshot: UserTransferSnapshot = {
            departments: [{ id: 'd1', name: 'Отдел' }],
            users: [
                {
                    id: 'u1',
                    login: 'user1',
                    passwordHash: '$argon2id$x',
                    mustChangePassword: false,
                    isActive: false,
                    roles: ['admin'],
                },
            ],
        };
        const query = new FakeExportQuery(snapshot);
        await expect(new ExportUsersUseCase(query).execute()).resolves.toEqual(snapshot);
        expect(query.calls).toBe(1);
    });
});
