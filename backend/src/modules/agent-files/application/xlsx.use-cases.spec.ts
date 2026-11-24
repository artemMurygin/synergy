import { describe, expect, it } from 'vitest';
import { AgentRunContext } from '../../../shared/agent-capability';
import { WorkspaceError, WorkspaceErrorCode } from '../domain/errors';
import { SheetSpec } from '../domain/sheet-spec';
import { WorkspaceFileName } from '../domain/workspace-file-name';
import { WorkspaceLimits } from '../domain/workspace-limits';
import { ExcelJsSpreadsheet } from '../infrastructure/exceljs-spreadsheet';
import { InMemoryWorkspaceStorage } from './test-doubles';
import { WorkspaceFactory } from './workspace-factory';
import { XlsxUseCases } from './xlsx.use-cases';

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
function setup(limits = WorkspaceLimits.of({ maxFiles: 3, maxBytes: 1_000_000 })) {
    const storage = new InMemoryWorkspaceStorage();
    const factory = new WorkspaceFactory(storage, limits);
    const xlsx = new XlsxUseCases(factory, storage, new ExcelJsSpreadsheet());
    const ctx = AgentRunContext.create({ userId: 'u1', threadId: 't1' });
    return { storage, factory, xlsx, ctx };
}

const codeOf = async (promise: Promise<unknown>): Promise<unknown> => {
    const error = await promise.catch((e: unknown) => e);
    return error instanceof WorkspaceError ? error.code : error;
};

const sheet = (rows = 3, columns = 2): SheetSpec =>
    SheetSpec.of({
        name: 'Сводка',
        header: Array.from({ length: columns }, (_, c) => `h${String(c)}`),
        rows: Array.from({ length: rows }, (_, i) =>
            Array.from({ length: columns }, (_, c) => (c === 0 ? `r${String(i)}` : i)),
        ),
    });

describe('XlsxUseCases', () => {
    it('creates a file, registers it in the workspace and inspects it', async () => {
        const { xlsx, ctx, factory } = setup();

        const entry = await xlsx.create({ ctx, name: 'out.xlsx', sheets: [sheet()] });

        expect(entry.name).toBe('out.xlsx');
        expect(entry.sizeBytes).toBeGreaterThan(0);
        expect(factory.forRun(ctx).totalBytes()).toBe(entry.sizeBytes);
        expect(await xlsx.inspect({ ctx, name: 'out.xlsx' })).toEqual({
            sheets: [{ name: 'Сводка', rows: 4, columns: 2, hidden: false }],
        });
    });

    it('rejects an existing name on create and a non-xlsx name', async () => {
        const { xlsx, ctx } = setup();
        await xlsx.create({ ctx, name: 'out.xlsx', sheets: [sheet()] });

        expect(await codeOf(xlsx.create({ ctx, name: 'out.xlsx', sheets: [sheet()] }))).toBe(
            WorkspaceErrorCode.NameTaken,
        );
        expect(await codeOf(xlsx.create({ ctx, name: 'out.txt', sheets: [sheet()] }))).toBe(
            WorkspaceErrorCode.NotXlsx,
        );
    });

    it('rejects create when file count limit is exceeded', async () => {
        const { xlsx, ctx } = setup(WorkspaceLimits.of({ maxFiles: 1, maxBytes: 1_000_000 }));
        await xlsx.create({ ctx, name: 'a.xlsx', sheets: [sheet()] });

        expect(await codeOf(xlsx.create({ ctx, name: 'b.xlsx', sheets: [sheet()] }))).toBe(
            WorkspaceErrorCode.FileCountLimit,
        );
    });

    it('rejects create when size limit is exceeded and leaves no file', async () => {
        const { xlsx, ctx, storage, factory } = setup(
            WorkspaceLimits.of({ maxFiles: 3, maxBytes: 100 }),
        );

        expect(await codeOf(xlsx.create({ ctx, name: 'a.xlsx', sheets: [sheet()] }))).toBe(
            WorkspaceErrorCode.TotalSizeLimit,
        );
        expect(factory.forRun(ctx).list()).toEqual([]);
        expect([...storage.dirs.values()].every((d) => d.size === 0)).toBe(true);
    });

    it('reads a range and passes the continuation', async () => {
        const { xlsx, ctx } = setup();
        await xlsx.create({ ctx, name: 'big.xlsx', sheets: [sheet(1000, 5)] });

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
        const { xlsx, ctx, storage, factory } = setup();
        factory.forRun(ctx).reserve(WorkspaceFileName.of('bad.xlsx'), 5);
        await storage.write(
            factory.workspaceIdOf(ctx),
            WorkspaceFileName.of('bad.xlsx'),
            Buffer.from('junk!'),
        );
        factory.forRun(ctx).reserve(WorkspaceFileName.of('locked.xlsx'), 8);
        await storage.write(
            factory.workspaceIdOf(ctx),
            WorkspaceFileName.of('locked.xlsx'),
            Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
        );

        expect(await codeOf(xlsx.inspect({ ctx, name: 'bad.xlsx' }))).toBe(
            WorkspaceErrorCode.Corrupted,
        );
        expect(await codeOf(xlsx.inspect({ ctx, name: 'locked.xlsx' }))).toBe(
            WorkspaceErrorCode.PasswordProtected,
        );
    });

    it('writes a range, updating the size', async () => {
        const { xlsx, ctx, factory } = setup();
        await xlsx.create({ ctx, name: 'out.xlsx', sheets: [sheet()] });

        const entry = await xlsx.write({
            ctx,
            name: 'out.xlsx',
            sheet: 'Сводка',
            range: 'A2',
            values: [['=1+1', 5]],
        });

        expect(factory.forRun(ctx).totalBytes()).toBe(entry.sizeBytes);
        const { rows } = await xlsx.read({
            ctx,
            name: 'out.xlsx',
            sheet: 'Сводка',
            range: 'A2:B2',
        });
        expect(rows[0]).toEqual([
            { kind: 'text', value: '=1+1' },
            { kind: 'number', value: 5 },
        ]);
    });

    it('rolls back accounting when storing the changed file fails', async () => {
        const { xlsx, ctx, factory, storage } = setup();
        const created = await xlsx.create({ ctx, name: 'out.xlsx', sheets: [sheet()] });
        storage.failNextWrite = true;

        await expect(
            xlsx.write({ ctx, name: 'out.xlsx', sheet: 'Сводка', range: 'A2', values: [['x']] }),
        ).rejects.toThrow('disk failure');

        expect(factory.forRun(ctx).totalBytes()).toBe(created.sizeBytes);
    });

    it('adds and removes sheets', async () => {
        const { xlsx, ctx } = setup();
        await xlsx.create({ ctx, name: 'out.xlsx', sheets: [sheet()] });

        await xlsx.addSheet({
            ctx,
            name: 'out.xlsx',
            sheet: SheetSpec.of({ name: 'Второй', header: ['x'], rows: [] }),
        });
        await xlsx.removeSheet({ ctx, name: 'out.xlsx', sheet: 'Сводка' });

        const info = await xlsx.inspect({ ctx, name: 'out.xlsx' });
        expect(info.sheets.map((s) => s.name)).toEqual(['Второй']);
    });

    it('does not lose edits of parallel xlsx_write calls to the same workbook', async () => {
        const { xlsx, ctx } = setup();
        await xlsx.create({ ctx, name: 'out.xlsx', sheets: [sheet()] });
        const text = (value: string): { kind: 'text'; value: string } => ({ kind: 'text', value });

        await Promise.all([
            xlsx.write({ ctx, name: 'out.xlsx', sheet: 'Сводка', range: 'A5', values: [['one']] }),
            xlsx.write({ ctx, name: 'out.xlsx', sheet: 'Сводка', range: 'A6', values: [['two']] }),
            xlsx.write({
                ctx,
                name: 'out.xlsx',
                sheet: 'Сводка',
                range: 'A7',
                values: [['three']],
            }),
        ]);

        const read = await xlsx.read({ ctx, name: 'out.xlsx', sheet: 'Сводка', range: 'A5:A7' });
        expect(read.rows).toEqual([[text('one')], [text('two')], [text('three')]]);
    });
});
