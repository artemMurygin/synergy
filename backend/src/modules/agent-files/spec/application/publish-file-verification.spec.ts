import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { AgentRunContext } from '../../../../shared/agent-capability';
import { PublishFileUseCase } from '../../application/publish-file.use-case';
import { PublishedFileRegistries } from '../../application/published-file-registry';
import { RecalcRegistries } from '../../application/recalc-registries';
import { InMemoryWorkspaceStorage } from '../../application/test-doubles';
import { WorkspaceFactory } from '../../application/workspace-factory';
import { WorkspaceError, WorkspaceErrorCode } from '../../domain/errors';
import type { OoxmlProblem } from '../../domain/ooxml-problem';
import { OoxmlValidatorPort } from '../../domain/ports/ooxml-validator.port';
import {
    UserFilesPort,
    type FindOwnedFileResult,
    type SaveDocumentInput,
    type UserFileRef,
} from '../../domain/ports/user-files.port';
import { RecalcReport } from '../../domain/recalc-report';
import { WorkspaceFileName } from '../../domain/workspace-file-name';
import { WorkspaceLimits } from '../../domain/workspace-limits';

class FakeUserFiles extends UserFilesPort {
    saved: SaveDocumentInput[] = [];
    findOwned(): Promise<FindOwnedFileResult> {
        return Promise.resolve({ status: 'not_found' });
    }
    open(): Promise<Buffer | null> {
        return Promise.resolve(null);
    }
    saveDocument(input: SaveDocumentInput): Promise<UserFileRef> {
        this.saved.push(input);
        return Promise.resolve({
            id: `saved-${String(this.saved.length)}`,
            name: input.name,
            mediaType: input.mediaType,
            kind: 'document',
            sizeBytes: input.buffer.length,
        });
    }
}

class FakeValidator extends OoxmlValidatorPort {
    calls: { kind: string; ignoreCells: string[] | undefined }[] = [];
    constructor(private readonly respond: (ignore: string[]) => OoxmlProblem[]) {
        super();
    }
    validate(
        _data: Buffer,
        kind: 'xlsx' | 'docx',
        ignoreCells?: string[],
    ): Promise<OoxmlProblem[]> {
        this.calls.push({ kind, ignoreCells });
        return Promise.resolve(this.respond(ignoreCells ?? []));
    }
}

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
function setup(validator?: OoxmlValidatorPort) {
    const storage = new InMemoryWorkspaceStorage();
    const factory = new WorkspaceFactory(
        storage,
        WorkspaceLimits.of({ maxFiles: 5, maxBytes: 1000 }),
    );
    const userFiles = new FakeUserFiles();
    const recalcs = new RecalcRegistries();
    const useCase = new PublishFileUseCase(
        factory,
        storage,
        userFiles,
        new PublishedFileRegistries(),
        validator,
        recalcs,
    );
    const ctx = AgentRunContext.create({ userId: 'u1', threadId: 't1' });
    const put = async (name: string, content: string): Promise<Buffer> => {
        const data = Buffer.from(content);
        const file = WorkspaceFileName.of(name);
        factory.forRun(ctx).reserve(file, data.length);
        await storage.write(factory.workspaceIdOf(ctx), file, data);
        return data;
    };
    const record = (name: string, data: Buffer, report: RecalcReport): void => {
        recalcs.forRun(ctx).record(name, createHash('sha256').update(data).digest('hex'), report);
    };
    return { useCase, userFiles, ctx, put, record };
}

const reportWith = (errors: Record<string, string[]>, notComputed: string[] = []): RecalcReport =>
    RecalcReport.of(
        {
            totalFormulas: 10,
            errors,
            notComputed: notComputed.map((cell) => ({ cell, reason: 'x' })),
        },
        50,
    );

describe('PublishFileUseCase: проверка файла', () => {
    it('вызывает валидатор для xlsx и docx, но не для csv', async () => {
        const validator = new FakeValidator(() => []);
        const { useCase, ctx, put } = setup(validator);
        await put('a.xlsx', 'x');
        await put('b.docx', 'y');
        await put('c.csv', 'z');
        await useCase.execute({ ctx, name: 'a.xlsx' });
        await useCase.execute({ ctx, name: 'b.docx' });
        await useCase.execute({ ctx, name: 'c.csv' });
        expect(validator.calls.map((c) => c.kind)).toEqual(['xlsx', 'docx']);
    });

    it('отклоняет повреждённый файл текстом «файл повреждён: …», ничего не сохраняя', async () => {
        const validator = new FakeValidator(() => [
            { kind: 'bad-xml', detail: 'word/document.xml: Некорректный XML' },
        ]);
        const { useCase, userFiles, ctx, put } = setup(validator);
        await put('b.docx', 'y');

        const error = await useCase.execute({ ctx, name: 'b.docx' }).catch((e: unknown) => e);
        expect(error).toBeInstanceOf(WorkspaceError);
        expect((error as WorkspaceError).code).toBe(WorkspaceErrorCode.Corrupted);
        expect((error as WorkspaceError).message).toBe(
            'файл повреждён: word/document.xml: Некорректный XML',
        );
        expect(userFiles.saved).toHaveLength(0);
        expect(ctx.attachments.list()).toEqual([]);
    });

    it('отклоняет непересчитанную книгу с подсказкой про xlsx_recalc', async () => {
        const validator = new FakeValidator(() => [
            { kind: 'uncalculated-formulas', detail: '3 ячеек без значений, например Лист!B5' },
        ]);
        const { useCase, userFiles, ctx, put } = setup(validator);
        await put('a.xlsx', 'x');

        const error = await useCase.execute({ ctx, name: 'a.xlsx' }).catch((e: unknown) => e);
        expect((error as WorkspaceError).message).toBe(
            'пересчитайте формулы перед публикацией (xlsx_recalc): 3 ячеек без значений, например Лист!B5',
        );
        expect(userFiles.saved).toHaveLength(0);
    });

    it('передаёт в ignoreCells notComputed отчёта по текущему хэшу', async () => {
        const validator = new FakeValidator(() => []);
        const { useCase, ctx, put, record } = setup(validator);
        const data = await put('a.xlsx', 'x');
        record('a.xlsx', data, reportWith({}, ['Лист!A1', 'Лист!A2']));

        await useCase.execute({ ctx, name: 'a.xlsx' });
        expect(validator.calls[0]?.ignoreCells).toEqual(['Лист!A1', 'Лист!A2']);
    });

    it('не берёт notComputed отчёта, если файл изменён после пересчёта', async () => {
        const validator = new FakeValidator(() => []);
        const { useCase, ctx, put, record } = setup(validator);
        record('a.xlsx', Buffer.from('old'), reportWith({}, ['Лист!A1']));
        await put('a.xlsx', 'new');

        await useCase.execute({ ctx, name: 'a.xlsx' });
        expect(validator.calls[0]?.ignoreCells).toEqual([]);
    });

    it('при ошибках формул в отчёте публикует с warnings', async () => {
        const validator = new FakeValidator(() => []);
        const { useCase, userFiles, ctx, put, record } = setup(validator);
        const data = await put('a.xlsx', 'x');
        record('a.xlsx', data, reportWith({ '#N/A': ['Лист!A1', 'Лист!A2'] }));

        const result = await useCase.execute({ ctx, name: 'a.xlsx' });
        expect(userFiles.saved).toHaveLength(1);
        expect(result.warnings).toHaveLength(1);
        expect(result.warnings?.[0]).toContain('в книге осталось 2 ошибок формул');
        expect(result.warnings?.[0]).toContain('#N/A');
        expect(result.warnings?.[0]).toContain('Лист!A1');
    });

    it('без отчёта или без ошибок warnings нет', async () => {
        const validator = new FakeValidator(() => []);
        const { useCase, ctx, put, record } = setup(validator);
        const data = await put('a.xlsx', 'x');
        expect((await useCase.execute({ ctx, name: 'a.xlsx' })).warnings).toBeUndefined();
        record('a.xlsx', data, reportWith({}));
        expect((await useCase.execute({ ctx, name: 'a.xlsx' })).warnings).toBeUndefined();
    });

    it('без валидатора публикует как прежде', async () => {
        const { useCase, userFiles, ctx, put } = setup();
        await put('a.xlsx', 'x');
        await useCase.execute({ ctx, name: 'a.xlsx' });
        expect(userFiles.saved).toHaveLength(1);
    });
});
