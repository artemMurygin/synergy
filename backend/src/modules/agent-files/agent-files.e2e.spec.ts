import { mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { PinoLogger } from 'nestjs-pino';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AgentRunContext, type AttachmentRef } from '../../shared/agent-capability';
import { DocxUseCases } from './application/docx.use-cases';
import { ImportFileUseCase } from './application/import-file.use-case';
import type { PresentationUseCases } from './application/presentation.use-cases';
import type { VerifyOfficeFileUseCase } from './application/verify-office-file.use-case';
import { PublishedFileRegistries } from './application/published-file-registry';
import { PublishFileUseCase } from './application/publish-file.use-case';
import { VerificationLedgers } from './application/verification-ledgers';
import { ViewImageUseCase } from './application/view-image.use-case';
import { WorkspaceFactory } from './application/workspace-factory';
import { WorkspaceFilesUseCases } from './application/workspace-files.use-cases';
import { XlsxUseCases } from './application/xlsx.use-cases';
import { SheetSpec } from './domain/sheet-spec';
import { ImageDescription } from './domain/image-description';
import { ImageResizerPort, type ImageMetadata } from './domain/ports/image-resizer.port';
import {
    UserFilesPort,
    type FindOwnedFileResult,
    type SaveDocumentInput,
    type UserFileRef,
} from './domain/ports/user-files.port';
import { VisionPort } from './domain/ports/vision.port';
import { ContentHash } from './domain/verification/content-hash';
import { VerificationReport } from './domain/verification/verification-report';
import { WorkspaceFileName } from './domain/workspace-file-name';
import { WorkspaceLimits } from './domain/workspace-limits';
import { DiskWorkspaceStorage } from './infrastructure/disk-workspace-storage';
import { DocxWordDocument } from './infrastructure/docx-word-document';
import { ExcelJsSpreadsheet } from './infrastructure/exceljs-spreadsheet';
import { createFileTools } from './interface/agent/file-tools';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Двойник модуля files: хранит вложения пользователя и сохранённые документы в памяти. */
class FakeUserFiles extends UserFilesPort {
    readonly saved: SaveDocumentInput[] = [];
    constructor(private readonly stored: Map<string, { ref: UserFileRef; data: Buffer }>) {
        super();
    }

    findOwned(ownerId: string, fileId: string): Promise<FindOwnedFileResult> {
        const item = this.stored.get(fileId);
        if (ownerId !== 'u1' || item === undefined) return Promise.resolve({ status: 'not_found' });
        return Promise.resolve({ status: 'found', file: item.ref });
    }

    open(fileId: string): Promise<Buffer | null> {
        return Promise.resolve(this.stored.get(fileId)?.data ?? null);
    }

    saveDocument(input: SaveDocumentInput): Promise<UserFileRef> {
        this.saved.push(input);
        return Promise.resolve({
            id: `gen-${String(this.saved.length)}`,
            name: input.name,
            mediaType: input.mediaType,
            kind: 'document',
            sizeBytes: input.buffer.length,
        });
    }
}

class FakeVision extends VisionPort {
    describe(): Promise<ImageDescription> {
        return Promise.resolve(ImageDescription.of('На фото таблица'));
    }
}

class FakeResizer extends ImageResizerPort {
    toJpeg(data: Buffer): Promise<Buffer> {
        return Promise.resolve(data);
    }

    metadata(): Promise<ImageMetadata> {
        return Promise.resolve({ format: 'png', widthPx: 1, heightPx: 1 });
    }
}

describe('agent-files: сквозной сценарий', () => {
    let base: string;
    let root: string;

    beforeEach(async () => {
        base = await mkdtemp(join(tmpdir(), 'agent-files-e2e-'));
        root = join(base, 'root');
        await mkdir(root);
    });

    afterEach(async () => {
        await rm(base, { recursive: true, force: true });
    });

    it('xlsx-вложение -> import -> read -> create -> publish: файл в ответе, папка удалена', async () => {
        const spreadsheet = new ExcelJsSpreadsheet();
        const source = await spreadsheet.create([
            SheetSpec.of({
                name: 'Цены',
                header: ['Товар', 'Цена'],
                rows: [
                    ['Яблоко', 10],
                    ['Груша', 20],
                ],
            }),
        ]);
        const stored = new Map<string, { ref: UserFileRef; data: Buffer }>([
            [
                'att-1',
                {
                    ref: {
                        id: 'att-1',
                        name: 'price.xlsx',
                        mediaType: XLSX,
                        kind: 'document',
                        sizeBytes: source.length,
                    },
                    data: source,
                },
            ],
            [
                'img-1',
                {
                    ref: {
                        id: 'img-1',
                        name: 'a.png',
                        mediaType: 'image/png',
                        kind: 'image',
                        sizeBytes: 3,
                    },
                    data: Buffer.from('png'),
                },
            ],
        ]);
        const userFiles = new FakeUserFiles(stored);
        const storage = new DiskWorkspaceStorage(root);
        const factory = new WorkspaceFactory(
            storage,
            WorkspaceLimits.of({ maxFiles: 20, maxBytes: 10_000_000 }),
        );
        const ctx = AgentRunContext.create({ userId: 'u1', threadId: 't1' });
        const events: AttachmentRef[] = [];
        ctx.attachments.subscribe((file) => events.push(file));
        const ledgers = new VerificationLedgers(3);
        const tools = createFileTools(
            {
                viewImage: new ViewImageUseCase(
                    userFiles,
                    new FakeResizer(),
                    new FakeVision(),
                    2000,
                    {
                        setContext: () => undefined,
                        info: () => undefined,
                        warn: () => undefined,
                    } as unknown as PinoLogger,
                ),
                importFile: new ImportFileUseCase(factory, storage, userFiles, ledgers),
                files: new WorkspaceFilesUseCases(factory, storage, ledgers),
                xlsx: new XlsxUseCases(factory, storage, spreadsheet, ledgers),
                docx: new DocxUseCases(factory, storage, new DocxWordDocument(), ledgers),
                // Презентации и проверка в этом сценарии не участвуют (сквозные сценарии: группа 15).
                presentation: {} as unknown as PresentationUseCases,
                verify: {} as unknown as VerifyOfficeFileUseCase,
                publish: new PublishFileUseCase(
                    factory,
                    storage,
                    userFiles,
                    new PublishedFileRegistries(),
                    ledgers,
                ),
            },
            ctx,
        );

        const description = await tools.view_image?.invoke({ fileId: 'img-1' });
        expect(description).toBe('На фото таблица');

        const imported = JSON.parse(await tools.import_file.invoke({ fileId: 'att-1' })) as {
            name: string;
        };
        expect(imported.name).toBe('price.xlsx');

        const read = JSON.parse(
            await tools.xlsx_read.invoke({ name: 'price.xlsx', sheet: 'Цены' }),
        ) as { rows: { kind: string; value?: unknown }[][] };
        expect(read.rows[1]?.map((c) => c.value)).toEqual(['Яблоко', 10]);

        await tools.xlsx_create.invoke({
            name: 'report.xlsx',
            sheets: [
                {
                    name: 'Итог',
                    header: ['Товар', 'Цена x2'],
                    rows: [
                        ['Яблоко', 20],
                        ['Груша', 40],
                    ],
                },
            ],
        });
        const [dirName] = await readdir(root);
        expect(dirName).toBeDefined();

        // Публикация xlsx разрешена только после проверки той же версии файла.
        const created = await storage.read(
            factory.workspaceIdOf(ctx),
            WorkspaceFileName.of('report.xlsx'),
        );
        ledgers.for(ctx).recordCheck({
            fileName: 'report.xlsx',
            hash: ContentHash.of(created),
            report: VerificationReport.accepted({ reviewedPages: [1], totalPages: 1 }),
            pageTexts: [],
        });

        const published = JSON.parse(await tools.publish_file.invoke({ name: 'report.xlsx' })) as {
            fileId: string;
            name: string;
            mediaType: string;
            kind: string;
        };
        expect(published).toMatchObject({ name: 'report.xlsx', mediaType: XLSX, kind: 'document' });

        expect(ctx.attachments.list().map((a) => a.fileId)).toEqual([published.fileId]);
        expect(events.map((a) => a.fileId)).toEqual([published.fileId]);
        expect(userFiles.saved).toHaveLength(1);
        const reread = await spreadsheet.read(
            userFiles.saved[0]?.buffer ?? Buffer.alloc(0),
            'Итог',
        );
        expect(reread.rows).toHaveLength(3);

        // повторная публикация того же содержимого не создаёт второй файл и событие
        await tools.publish_file.invoke({ name: 'report.xlsx' });
        expect(userFiles.saved).toHaveLength(1);
        expect(events).toHaveLength(1);

        await ctx.finish();
        expect(await readdir(root)).toEqual([]);
    });
});
