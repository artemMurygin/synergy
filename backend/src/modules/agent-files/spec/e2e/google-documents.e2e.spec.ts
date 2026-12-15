import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AgentRunContext } from '../../../../shared/agent-capability';
import { AGENT_FILES_CONFIG } from '../../agent-files.config';
import { DeliverGoogleFileUseCase } from '../../application/google/deliver-google-file.use-case';
import { type GoogleDocsUseCases } from '../../application/google/google-docs.use-cases';
import { GoogleFilesUseCases } from '../../application/google/google-files.use-cases';
import { type GoogleSheetsUseCases } from '../../application/google/google-sheets.use-cases';
import { GoogleSlidesUseCases } from '../../application/google/google-slides.use-cases';
import { SlideChangeJournal } from '../../application/google/slide-change-journal';
import { VerificationLedgers } from '../../application/google/verification-ledgers';
import { VerifyGoogleFileUseCase } from '../../application/google/verify-google-file.use-case';
import { PublishedFileRegistries } from '../../application/published-file-registry';
import { PublishFileUseCase } from '../../application/publish-file.use-case';
import { InMemoryWorkspaceStorage } from '../../application/test-doubles';
import { WorkspaceFactory } from '../../application/workspace-factory';
import { TemplateCatalog } from '../../domain/google/document-template';
import type { SlideOperation } from '../../domain/google/slide-operations';
import { ImageResizerPort } from '../../domain/ports/image-resizer.port';
import {
    UserFilesPort,
    type FindOwnedFileResult,
    type SaveDocumentInput,
    type UserFileRef,
} from '../../domain/ports/user-files.port';
import { WorkspaceLimits } from '../../domain/workspace-limits';
import { createFileTools, type FileToolsDeps } from '../../interface/agent/file-tools';
import { buildFilesAgentPrompt } from '../../interface/agent/files-agent-prompt';
import { createGoogleFileTools } from '../../interface/agent/google-file-tools';
import {
    FakeDocumentReview,
    FakeEmployeeEmail,
    FakePageRasterizer,
    InMemoryGoogleDocs,
    InMemoryGoogleDrive,
    InMemoryGoogleSheets,
    InMemoryGoogleSlides,
} from '../support/google-doubles';

const PPTX = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';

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

class FakeResizer extends ImageResizerPort {
    toJpeg(data: Buffer): Promise<Buffer> {
        return Promise.resolve(data);
    }
}

/** Slides-двойник, который применяет `replaceText` к тексту слайдов. */
class TextAwareSlides extends InMemoryGoogleSlides {
    override async apply(input: {
        id: Parameters<InMemoryGoogleSlides['apply']>[0]['id'];
        operations: SlideOperation[];
        images: Map<string, string>;
    }): Promise<{ changedSlideIds: string[] }> {
        const summaries = this.slides.get(input.id) ?? [];
        for (const op of input.operations)
            if (op.type === 'replaceText')
                for (const s of summaries) s.text = s.text.split(op.find).join(op.replace);
        this.changedSlideIds = summaries.map((s) => s.objectId);
        return super.apply(input);
    }
}

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
function setup() {
    const stored = new Map<string, { ref: UserFileRef; data: Buffer }>([
        [
            'att-1',
            {
                ref: {
                    id: 'att-1',
                    name: 'deck.pptx',
                    mediaType: PPTX,
                    kind: 'document',
                    sizeBytes: 4,
                },
                data: Buffer.from('pptx'),
            },
        ],
    ]);
    const userFiles = new FakeUserFiles(stored);
    const drive = new InMemoryGoogleDrive();
    const slides = new TextAwareSlides(drive);
    const sheets = new InMemoryGoogleSheets(drive);
    const storage = new InMemoryWorkspaceStorage();
    const factory = new WorkspaceFactory(
        storage,
        WorkspaceLimits.of({ maxFiles: 10, maxBytes: 10_000 }),
    );
    const ledgers = new VerificationLedgers(3);
    const journal = new SlideChangeJournal();
    const catalog = TemplateCatalog.of([]);
    const files = new GoogleFilesUseCases(drive, userFiles, catalog, ledgers);
    const publish = new PublishFileUseCase(
        factory,
        storage,
        userFiles,
        new PublishedFileRegistries(),
    );
    const deps = {
        files,
        docs: {} as GoogleDocsUseCases,
        sheets: {} as GoogleSheetsUseCases,
        slides: new GoogleSlidesUseCases(drive, slides, files, catalog, factory, storage, journal),
        verify: new VerifyGoogleFileUseCase(
            files,
            drive,
            slides,
            sheets,
            new InMemoryGoogleDocs(drive),
            new FakePageRasterizer(),
            new FakeDocumentReview(),
            new FakeResizer(),
            ledgers,
            journal,
            { reviewMaxPages: 12, reviewImageMaxSidePx: 800 },
        ),
        deliver: new DeliverGoogleFileUseCase(
            files,
            drive,
            ledgers,
            new FakeEmployeeEmail({ u1: 'a@x.ru' }),
            publish,
            factory,
            storage,
        ),
    };
    const ctx = AgentRunContext.create({ userId: 'u1', threadId: 't1' });
    return { drive, slides, userFiles, ctx, tools: createGoogleFileTools(deps, ctx) };
}

describe('google-documents: сквозной сценарий', () => {
    it('pptx -> import -> apply -> verify (замечание) -> исправление -> verify (принято) -> deliver', async () => {
        const t = setup();
        const imported = JSON.parse(await t.tools.gfile_import.invoke({ fileId: 'att-1' })) as {
            fileId: string;
            kind: string;
        };
        expect(imported.kind).toBe('presentation');
        const fileId = imported.fileId;
        t.slides.slides.set(fileId, [
            {
                number: 1,
                objectId: 's1',
                layout: 'TITLE',
                text: 'Итоги года ЧЕРНОВИК',
                hasImages: false,
                hasCharts: false,
            },
        ]);

        // выдача без проверки отклонена
        const early = await t.tools.gfile_deliver.invoke({ fileId });
        expect(early).toMatch(/провер/i);
        expect(t.ctx.attachments.list()).toEqual([]);

        await t.tools.gslides_apply.invoke({
            fileId,
            operations: [{ type: 'replaceText', find: 'ЧЕРНОВИК', replace: '{{date}}' }],
        });
        const first = await t.tools.gfile_verify.invoke({ fileId });
        expect(first).toContain('{{date}}');

        // правка после замечания делает прежнюю проверку недействительной
        await t.tools.gslides_apply.invoke({
            fileId,
            operations: [{ type: 'replaceText', find: '{{date}}', replace: '14.12.2026' }],
        });
        expect(await t.tools.gfile_deliver.invoke({ fileId })).toMatch(/провер/i);

        const second = await t.tools.gfile_verify.invoke({ fileId });
        expect(second).not.toContain('{{date}}');

        const delivered = JSON.parse(await t.tools.gfile_deliver.invoke({ fileId })) as {
            webViewLink: string | null;
            published: string[];
        };
        expect(delivered.webViewLink).toContain(fileId);
        expect(delivered.published).toEqual(['deck.pptx']);
        expect(t.ctx.attachments.list().map((a) => a.name)).toEqual(['deck.pptx']);
        expect(t.userFiles.saved[0]?.mediaType).toBe(PPTX);
        expect(t.drive.files.get(fileId)?.permissions).toEqual([
            { email: 'a@x.ru', role: 'writer' },
        ]);
    });
});

describe('google-documents: Google выключен', () => {
    let base: string;
    beforeEach(async () => {
        base = await mkdtemp(join(tmpdir(), 'google-off-'));
    });
    afterEach(async () => {
        await rm(base, { recursive: true, force: true });
    });

    it('sharedDriveId по умолчанию null: интеграция не включается', () => {
        expect(AGENT_FILES_CONFIG.forProfile('production').google.sharedDriveId).toBeNull();
        expect(AGENT_FILES_CONFIG.forProfile('development').google.sharedDriveId).toBeNull();
    });

    it('специалист без Google: нет инструментов g*, промпт не упоминает Google', () => {
        const ctx = AgentRunContext.create({ userId: 'u1', threadId: 't1' });
        const tools = createFileTools(
            {
                viewImage: null,
                importFile: {},
                files: {},
                xlsx: {},
                docx: {},
                publish: {},
            } as unknown as FileToolsDeps,
            ctx,
        );
        expect(
            Object.keys(tools).filter((n) => /^g(file|doc|sheet|slides|templates)_/.test(n)),
        ).toEqual([]);
        const prompt = buildFilesAgentPrompt({
            visionEnabled: false,
            googleEnabled: false,
            templates: [],
        });
        expect(prompt).not.toMatch(/google|gfile_|gdoc_|gsheet_|gslides_/i);
    });
});
