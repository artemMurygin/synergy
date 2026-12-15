import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { AgentRunContext } from '../../../../shared/agent-capability';
import { WorkspaceError, WorkspaceErrorCode } from '../../domain/errors';
import { WorkspaceFileName } from '../../domain/workspace-file-name';
import { WorkspaceLimits } from '../../domain/workspace-limits';
import { ExcelJsSpreadsheet } from '../../infrastructure/exceljs-spreadsheet';
import { InMemoryWorkspaceStorage } from '../../application/test-doubles';
import { WorkspaceFactory } from '../../application/workspace-factory';
import { XlsxUseCases } from '../../application/xlsx.use-cases';

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
function setup() {
    const storage = new InMemoryWorkspaceStorage();
    const factory = new WorkspaceFactory(
        storage,
        WorkspaceLimits.of({ maxFiles: 3, maxBytes: 1_000_000 }),
    );
    const xlsx = new XlsxUseCases(factory, storage, new ExcelJsSpreadsheet());
    const ctx = AgentRunContext.create({ userId: 'u1', threadId: 't1' });
    /** Кладёт файл в рабочую папку запуска напрямую (создания xlsx в use case больше нет). */
    const put = async (name: string, data: Buffer): Promise<void> => {
        const fileName = WorkspaceFileName.of(name);
        factory.forRun(ctx).reserve(fileName, data.length);
        await storage.write(factory.workspaceIdOf(ctx), fileName, data);
    };
    return { xlsx, ctx, put };
}

const codeOf = async (promise: Promise<unknown>): Promise<unknown> => {
    const error = await promise.catch((e: unknown) => e);
    return error instanceof WorkspaceError ? error.code : error;
};

async function book(rows: number, columns: number): Promise<Buffer> {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Сводка');
    ws.addRow(Array.from({ length: columns }, (_, c) => `h${String(c)}`));
    for (let r = 0; r < rows; r += 1) {
        ws.addRow(Array.from({ length: columns }, (_, c) => (c === 0 ? `r${String(r)}` : r)));
    }
    return Buffer.from(await wb.xlsx.writeBuffer());
}

describe('XlsxUseCases', () => {
    it('inspects a workbook from the workspace', async () => {
        const { xlsx, ctx, put } = setup();
        await put('out.xlsx', await book(3, 2));

        expect(await xlsx.inspect({ ctx, name: 'out.xlsx' })).toEqual({
            sheets: [{ name: 'Сводка', rows: 4, columns: 2, hidden: false }],
        });
    });

    it('reads a range and passes the continuation', async () => {
        const { xlsx, ctx, put } = setup();
        await put('big.xlsx', await book(1000, 5));

        const result = await xlsx.read({ ctx, name: 'big.xlsx', sheet: 'Сводка' });

        expect(result.rows.length).toBeGreaterThan(0);
        expect(result.nextRange).toBeDefined();
    });

    it('fails to read a missing file or a non-xlsx name', async () => {
        const { xlsx, ctx } = setup();

        expect(await codeOf(xlsx.read({ ctx, name: 'no.xlsx', sheet: 'S' }))).toBe(
            WorkspaceErrorCode.NotFound,
        );
        expect(await codeOf(xlsx.inspect({ ctx, name: 'a.txt' }))).toBe(WorkspaceErrorCode.NotXlsx);
    });

    it('reports a corrupted file and a password-protected file', async () => {
        const { xlsx, ctx, put } = setup();
        await put('bad.xlsx', Buffer.from('junk!'));
        await put('locked.xlsx', Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]));

        expect(await codeOf(xlsx.inspect({ ctx, name: 'bad.xlsx' }))).toBe(
            WorkspaceErrorCode.Corrupted,
        );
        expect(await codeOf(xlsx.inspect({ ctx, name: 'locked.xlsx' }))).toBe(
            WorkspaceErrorCode.PasswordProtected,
        );
    });
});
