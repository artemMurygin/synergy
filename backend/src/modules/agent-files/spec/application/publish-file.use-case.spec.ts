import { describe, expect, it } from 'vitest';
import { AgentRunContext } from '../../../../shared/agent-capability';
import {
    DocumentVerificationRequiredError,
    PdfProvenanceError,
    WorkspaceError,
    WorkspaceErrorCode,
} from '../../domain/errors';
import {
    UserFilesPort,
    type FindOwnedFileResult,
    type SaveDocumentInput,
    type UserFileRef,
} from '../../domain/ports/user-files.port';
import { WorkspaceFileName } from '../../domain/workspace-file-name';
import { WorkspaceLimits } from '../../domain/workspace-limits';
import { PublishedFileRegistries } from '../../application/published-file-registry';
import { PublishFileUseCase } from '../../application/publish-file.use-case';
import { InMemoryWorkspaceStorage } from '../../application/test-doubles';
import { VerificationLedgers } from '../../application/verification-ledgers';
import { WorkspaceFactory } from '../../application/workspace-factory';
import { ContentHash } from '../../domain/verification/content-hash';
import { DocumentIssue } from '../../domain/verification/document-issue';
import { PdfProvenance } from '../../domain/verification/pdf-provenance';
import { VerificationReport } from '../../domain/verification/verification-report';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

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

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
function setup() {
    const storage = new InMemoryWorkspaceStorage();
    const factory = new WorkspaceFactory(
        storage,
        WorkspaceLimits.of({ maxFiles: 5, maxBytes: 1000 }),
    );
    const userFiles = new FakeUserFiles();
    const ledgers = new VerificationLedgers(3);
    const useCase = new PublishFileUseCase(
        factory,
        storage,
        userFiles,
        new PublishedFileRegistries(),
        ledgers,
    );
    const ctx = AgentRunContext.create({ userId: 'u1', threadId: 't1' });

    const put = async (name: string, content: Buffer | string): Promise<void> => {
        const data = Buffer.from(content);
        const file = WorkspaceFileName.of(name);
        const workspace = factory.forRun(ctx);
        if (workspace.has(file)) workspace.release(file);
        workspace.reserve(file, data.length);
        await storage.write(factory.workspaceIdOf(ctx), file, data);
    };
    /** Записывает проверку текущего содержимого файла в журнал запуска. */
    const verify = async (name: string, report?: VerificationReport): Promise<void> => {
        const data = await storage.read(factory.workspaceIdOf(ctx), WorkspaceFileName.of(name));
        ledgers.for(ctx).recordCheck({
            fileName: name,
            hash: ContentHash.of(data),
            report: report ?? VerificationReport.accepted({ reviewedPages: [1], totalPages: 1 }),
            pageTexts: [],
        });
    };
    const importUnchanged = async (name: string): Promise<void> => {
        const data = await storage.read(factory.workspaceIdOf(ctx), WorkspaceFileName.of(name));
        ledgers.for(ctx).recordImport({ fileName: name, hash: ContentHash.of(data) });
    };
    return { storage, userFiles, useCase, ctx, put, verify, importUnchanged, ledgers, factory };
}

const codeOf = async (promise: Promise<unknown>): Promise<unknown> => {
    const error = await promise.catch((e: unknown) => e);
    return error instanceof WorkspaceError ? error.code : error;
};

describe('PublishFileUseCase', () => {
    it('публикует .pptx с MIME презентации', async () => {
        const { useCase, userFiles, ctx, put, verify } = setup();
        await put('deck.pptx', 'pptx-bytes');
        await verify('deck.pptx');

        await useCase.execute({ ctx, name: 'deck.pptx' });

        expect(userFiles.saved[0]?.mediaType).toBe(
            'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        );
    });

    it('сохраняет файл как документ пользователя и добавляет вложение в ctx', async () => {
        const { useCase, userFiles, ctx, put, verify } = setup();
        await put('result.xlsx', 'xlsx-bytes');
        await verify('result.xlsx');

        const ref = await useCase.execute({ ctx, name: 'result.xlsx' });

        expect(userFiles.saved).toHaveLength(1);
        expect(userFiles.saved[0]).toMatchObject({
            ownerId: 'u1',
            name: 'result.xlsx',
            mediaType: XLSX,
        });
        expect(userFiles.saved[0]?.buffer.toString()).toBe('xlsx-bytes');
        expect(ref).toMatchObject({ fileId: 'saved-1', name: 'result.xlsx', kind: 'document' });
        expect(ctx.attachments.list().map((a) => a.fileId)).toEqual(['saved-1']);
    });

    it('отклоняет пустой файл, ничего не прикладывая', async () => {
        const { useCase, userFiles, ctx, put, verify } = setup();
        await put('empty.xlsx', '');
        await verify('empty.xlsx');

        expect(await codeOf(useCase.execute({ ctx, name: 'empty.xlsx' }))).toBe(
            WorkspaceErrorCode.InvalidSpec,
        );
        expect(userFiles.saved).toHaveLength(0);
        expect(ctx.attachments.list()).toEqual([]);
    });

    it('отклоняет неподдерживаемый тип с перечнем допустимых', async () => {
        const { useCase, userFiles, ctx, put } = setup();
        await put('run.exe', 'MZ');

        const error = await useCase.execute({ ctx, name: 'run.exe' }).catch((e: unknown) => e);
        expect(error).toBeInstanceOf(WorkspaceError);
        expect((error as WorkspaceError).code).toBe(WorkspaceErrorCode.UnsupportedKind);
        expect((error as WorkspaceError).message).toContain('xlsx');
        expect((error as WorkspaceError).message).toContain('docx');
        expect(userFiles.saved).toHaveLength(0);
        expect(ctx.attachments.list()).toEqual([]);
    });

    it('не публикует изображения', async () => {
        const { useCase, userFiles, ctx, put } = setup();
        await put('pic.png', 'png');

        expect(await codeOf(useCase.execute({ ctx, name: 'pic.png' }))).toBe(
            WorkspaceErrorCode.UnsupportedKind,
        );
        expect(userFiles.saved).toHaveLength(0);
    });

    it('отсутствующий файл папки даёт «не найден»', async () => {
        const { useCase, ctx } = setup();
        expect(await codeOf(useCase.execute({ ctx, name: 'nope.xlsx' }))).toBe(
            WorkspaceErrorCode.NotFound,
        );
    });

    it('повторная публикация того же файла возвращает прежний fileId без дубликата', async () => {
        const { useCase, userFiles, ctx, put, verify } = setup();
        await put('result.xlsx', 'same');
        await verify('result.xlsx');

        const first = await useCase.execute({ ctx, name: 'result.xlsx' });
        const second = await useCase.execute({ ctx, name: 'result.xlsx' });

        expect(second.fileId).toBe(first.fileId);
        expect(userFiles.saved).toHaveLength(1);
        expect(ctx.attachments.list()).toHaveLength(1);
    });

    it('изменённое содержимое даёт новый файл', async () => {
        const { useCase, userFiles, ctx, put, verify } = setup();
        await put('result.xlsx', 'v1');
        await verify('result.xlsx');
        const first = await useCase.execute({ ctx, name: 'result.xlsx' });
        await put('result.xlsx', 'v2');
        await verify('result.xlsx');
        const second = await useCase.execute({ ctx, name: 'result.xlsx' });

        expect(second.fileId).not.toBe(first.fileId);
        expect(userFiles.saved).toHaveLength(2);
        expect(ctx.attachments.list()).toHaveLength(2);
    });

    describe('шлюз проверки', () => {
        const messageOf = async (promise: Promise<unknown>): Promise<string> => {
            const error = await promise.catch((e: unknown) => e);
            return error instanceof Error ? error.message : '';
        };

        it.each(['a.xlsx', 'a.docx', 'a.pptx'])(
            'непроверенный %s отклоняется: «файл требует проверки», ничего не сохраняется',
            async (name) => {
                const { useCase, userFiles, ctx, put } = setup();
                await put(name, 'bytes');

                const error = await useCase.execute({ ctx, name }).catch((e: unknown) => e);

                expect(error).toBeInstanceOf(DocumentVerificationRequiredError);
                expect((error as Error).message).toContain('требует проверки');
                expect(userFiles.saved).toHaveLength(0);
                expect(ctx.attachments.list()).toEqual([]);
            },
        );

        it('изменённый после проверки файл отклоняется: «файл изменён и требует проверки»', async () => {
            const { useCase, userFiles, ctx, put, verify } = setup();
            await put('a.docx', 'v1');
            await verify('a.docx');
            await put('a.docx', 'v2');

            const message = await messageOf(useCase.execute({ ctx, name: 'a.docx' }));

            expect(message).toContain('изменён и требует проверки');
            expect(userFiles.saved).toHaveLength(0);
        });

        it('неизменённое вложение публикуется без проверки', async () => {
            const { useCase, userFiles, ctx, put, importUnchanged } = setup();
            await put('in.xlsx', 'original');
            await importUnchanged('in.xlsx');

            const ref = await useCase.execute({ ctx, name: 'in.xlsx' });

            expect(ref.fileId).toBe('saved-1');
            expect(userFiles.saved).toHaveLength(1);
        });

        it.each(['a.csv', 'a.txt'])('%s публикуется без проверки', async (name) => {
            const { useCase, ctx, put } = setup();
            await put(name, 'data');

            await expect(useCase.execute({ ctx, name })).resolves.toMatchObject({ name });
        });

        it('после исчерпания кругов публикация разрешена с оставшимися замечаниями', async () => {
            const { useCase, ctx, put, verify } = setup();
            await put('a.pptx', 'bytes');
            const issue = DocumentIssue.of({
                source: 'visual',
                kind: 'overflow',
                page: 2,
                location: null,
                description: 'текст выходит за границу',
            });
            await verify(
                'a.pptx',
                VerificationReport.withIssues({
                    issues: [issue],
                    reviewedPages: [1, 2],
                    totalPages: 2,
                }),
            );

            const result = await useCase.execute({ ctx, name: 'a.pptx' });

            expect(result.remainingIssues).toEqual([issue.toText()]);
        });

        it('принятый отчёт не добавляет замечаний', async () => {
            const { useCase, ctx, put, verify } = setup();
            await put('a.pptx', 'bytes');
            await verify('a.pptx');

            const result = await useCase.execute({ ctx, name: 'a.pptx' });

            expect(result.remainingIssues).toEqual([]);
        });
    });

    describe('PDF', () => {
        /** docx проверен и экспортирован в report.pdf: происхождение записано в журнал. */
        const exported = async (s: ReturnType<typeof setup>, pdf = 'pdf-bytes'): Promise<void> => {
            await s.put('report.docx', 'docx');
            await s.verify('report.docx');
            await s.put('report.pdf', pdf);
            s.ledgers.for(s.ctx).recordPdfExport(
                PdfProvenance.of({
                    pdfName: 'report.pdf',
                    pdfHash: ContentHash.of(Buffer.from(pdf)),
                    sourceName: 'report.docx',
                    sourceHash: ContentHash.of(Buffer.from('docx')),
                }),
            );
        };

        it('PDF, полученный экспортом проверенного файла, публикуется', async () => {
            const s = setup();
            await exported(s);

            const ref = await s.useCase.execute({ ctx: s.ctx, name: 'report.pdf' });

            expect(ref).toMatchObject({ name: 'report.pdf' });
            expect(s.userFiles.saved[0]?.mediaType).toBe('application/pdf');
        });

        it('PDF без записи об экспорте (например, из скрипта) отклоняется', async () => {
            const s = setup();
            await s.put('forged.pdf', 'from-script');

            const error = await s.useCase
                .execute({ ctx: s.ctx, name: 'forged.pdf' })
                .catch((e: unknown) => e);

            expect(error).toBeInstanceOf(PdfProvenanceError);
            expect((error as Error).message).toContain(
                'PDF нужно получить экспортом из проверенного файла',
            );
            expect(s.userFiles.saved).toHaveLength(0);
        });

        it('PDF отклоняется, если исходник изменён после экспорта', async () => {
            const s = setup();
            await exported(s);
            await s.put('report.docx', 'docx-changed');

            await expect(
                s.useCase.execute({ ctx: s.ctx, name: 'report.pdf' }),
            ).rejects.toBeInstanceOf(PdfProvenanceError);
        });

        it('PDF отклоняется, если исходник удалён', async () => {
            const s = setup();
            await exported(s);
            const workspace = s.factory.forRun(s.ctx);
            const source = WorkspaceFileName.of('report.docx');
            await s.storage.remove(s.factory.workspaceIdOf(s.ctx), source);
            workspace.release(source);

            await expect(
                s.useCase.execute({ ctx: s.ctx, name: 'report.pdf' }),
            ).rejects.toBeInstanceOf(PdfProvenanceError);
        });

        it('PDF с изменённым содержимым отклоняется', async () => {
            const s = setup();
            await exported(s);
            await s.put('report.pdf', 'tampered');

            await expect(
                s.useCase.execute({ ctx: s.ctx, name: 'report.pdf' }),
            ).rejects.toBeInstanceOf(PdfProvenanceError);
        });
    });
});
