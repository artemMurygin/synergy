import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ExportUsersUseCase } from '../../../application/export-users.use-case';
import { ImportUsersUseCase } from '../../../application/import-users.use-case';
import { UserImportInvalidError } from '../../../domain/errors';
import { UserTransferController } from '../../../interface/http/user-transfer.controller';
import {
    type AdminHttpFixture,
    startAdminHttpFixture,
} from '../../../interface/http/testing/admin-http-fixture';

const exportUseCase = { execute: vi.fn() };
const importUseCase = { execute: vi.fn() };

const SNAPSHOT = { departments: [], users: [] };
const REPORT = {
    dryRun: false,
    departments: { created: [], skipped: [] },
    users: { created: [], skipped: [] },
};

describe('UserTransferController', () => {
    let fixture: AdminHttpFixture;

    beforeAll(async () => {
        fixture = await startAdminHttpFixture({
            controllers: [UserTransferController],
            providers: [
                { provide: ExportUsersUseCase, useValue: exportUseCase },
                { provide: ImportUsersUseCase, useValue: importUseCase },
            ],
        });
    });

    afterAll(async () => {
        await fixture.app.close();
    });

    beforeEach(() => {
        vi.resetAllMocks();
        exportUseCase.execute.mockResolvedValue(SNAPSHOT);
        importUseCase.execute.mockResolvedValue(REPORT);
    });

    const post = (query: string, body: unknown): Promise<Response> =>
        fetch(`${fixture.base}/admin/users/import${query}`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body),
        });

    it('exports the snapshot without a token and forbids caching', async () => {
        const res = await fetch(`${fixture.base}/admin/users/export`);

        expect(res.status).toBe(200);
        expect(res.headers.get('cache-control')).toBe('no-store');
        expect(await res.json()).toEqual(SNAPSHOT);
    });

    it('imports for real by default', async () => {
        const res = await post('', { departments: [], users: [] });

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual(REPORT);
        expect(importUseCase.execute).toHaveBeenCalledWith(
            { departments: [], users: [] },
            { dryRun: false },
        );
    });

    it('passes dryRun=true and dryRun=false', async () => {
        await post('?dryRun=true', {});
        await post('?dryRun=false', {});

        expect(importUseCase.execute.mock.calls.map((call: unknown[]) => call[1])).toEqual([
            { dryRun: true },
            { dryRun: false },
        ]);
    });

    it('answers 400 USER_IMPORT_INVALID with problems', async () => {
        importUseCase.execute.mockRejectedValue(new UserImportInvalidError(['bad hash']));

        const res = await post('', {});

        expect(res.status).toBe(400);
        expect(await res.json()).toMatchObject({
            code: 'USER_IMPORT_INVALID',
            problems: ['bad hash'],
        });
    });
});
