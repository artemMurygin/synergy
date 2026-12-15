import { describe, expect, it } from 'vitest';
import { AgentRunContext } from '../../../../../shared/agent-capability';
import { GoogleFilesUseCases } from '../../../application/google/google-files.use-cases';
import { VerificationLedgers } from '../../../application/google/verification-ledgers';
import { VerificationReport } from '../../../domain/verification/verification-report';
import {
    ForeignRemoteDocumentError,
    InvalidRemoteSpecError,
    InvalidRemoteFileIdError,
    VerificationRoundsExhaustedError,
    WorkspaceError,
} from '../../../domain/errors';
import { ChatBinding } from '../../../domain/google/chat-binding';
import { DocumentTemplate, TemplateCatalog } from '../../../domain/google/document-template';
import {
    UserFilesPort,
    type FindOwnedFileResult,
    type SaveDocumentInput,
    type UserFileRef,
} from '../../../domain/ports/user-files.port';
import { InMemoryGoogleDrive } from '../../support/google-doubles';

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const PPTX = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';

class FakeUserFiles extends UserFilesPort {
    files = new Map<string, { result: FindOwnedFileResult; content: Buffer | null }>();
    add(ref: UserFileRef, content: Buffer | null = Buffer.from('data')): void {
        this.files.set(ref.id, { result: { status: 'found', file: ref }, content });
    }
    findOwned(ownerId: string, fileId: string): Promise<FindOwnedFileResult> {
        if (ownerId !== 'u1') return Promise.resolve({ status: 'not_found' });
        return Promise.resolve(this.files.get(fileId)?.result ?? { status: 'not_found' });
    }
    open(fileId: string): Promise<Buffer | null> {
        return Promise.resolve(this.files.get(fileId)?.content ?? null);
    }
    saveDocument(_input: SaveDocumentInput): Promise<UserFileRef> {
        throw new Error('not used');
    }
}

const ref = (over: Partial<UserFileRef> = {}): UserFileRef => ({
    id: 'f1',
    name: 'report.docx',
    mediaType: DOCX,
    kind: 'document',
    sizeBytes: 4,
    ...over,
});

const catalog = TemplateCatalog.of([
    DocumentTemplate.of({
        key: 'letter',
        kind: 'document',
        fileId: 'x',
        title: 'Письмо',
        purpose: 'p',
    }),
    DocumentTemplate.of({
        key: 'deck',
        kind: 'presentation',
        fileId: 'y',
        title: 'Дека',
        purpose: 'p',
    }),
]);

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
function setup() {
    const drive = new InMemoryGoogleDrive();
    const userFiles = new FakeUserFiles();
    const ledgers = new VerificationLedgers(1);
    const useCases = new GoogleFilesUseCases(drive, userFiles, catalog, ledgers);
    const ctx = AgentRunContext.create({ userId: 'u1', threadId: 't1' });
    return { drive, userFiles, useCases, ctx, ledgers };
}

const bind = (threadId: string, kind: 'document' | 'spreadsheet' = 'document'): ChatBinding =>
    ChatBinding.of({ threadId, userId: 'u1', kind });

describe('GoogleFilesUseCases', () => {
    it('list отдаёт только файлы текущего чата', async () => {
        const { drive, useCases, ctx } = setup();
        const mine = await drive.createEmpty({
            title: 'a',
            kind: 'spreadsheet',
            binding: bind('t1', 'spreadsheet'),
        });
        await drive.createEmpty({
            title: 'b',
            kind: 'spreadsheet',
            binding: bind('t2', 'spreadsheet'),
        });
        const list = await useCases.list(ctx);
        expect(list.map((f) => f.id)).toEqual([mine.id]);
    });

    it('importAttachment создаёт Google-файл с привязкой из ctx для docx, xlsx, pptx', async () => {
        const { drive, userFiles, useCases, ctx } = setup();
        userFiles.add(ref({ id: 'd', name: 'report.docx', mediaType: DOCX }));
        userFiles.add(ref({ id: 's', name: 'data.xlsx', mediaType: XLSX }));
        userFiles.add(ref({ id: 'p', name: 'deck.pptx', mediaType: PPTX }));
        const doc = await useCases.importAttachment(ctx, 'd');
        const sheet = await useCases.importAttachment(ctx, 's');
        const deck = await useCases.importAttachment(ctx, 'p');
        expect([doc.kind, sheet.kind, deck.kind]).toEqual([
            'document',
            'spreadsheet',
            'presentation',
        ]);
        expect(doc.title).toBe('report');
        expect(doc.binding?.threadId).toBe('t1');
        expect(doc.binding?.userId).toBe('u1');
        expect(drive.files.get(doc.id)?.contentMime).toBe(DOCX);
        expect(drive.files.get(doc.id)?.content.toString()).toBe('data');
    });

    it('importAttachment отклоняет другой тип с перечнем допустимых', async () => {
        const { userFiles, useCases, ctx } = setup();
        userFiles.add(ref({ mediaType: 'application/pdf', name: 'a.pdf' }));
        const error = await useCases.importAttachment(ctx, 'f1').catch((e: unknown) => e);
        expect(error).toBeInstanceOf(InvalidRemoteSpecError);
        expect((error as Error).message).toMatch(/docx, xlsx, pptx/);
    });

    it('importAttachment: чужой или отсутствующий файл — ошибка', async () => {
        const { useCases } = setup();
        const other = AgentRunContext.create({ userId: 'u2', threadId: 't1' });
        await expect(useCases.importAttachment(other, 'f1')).rejects.toBeInstanceOf(WorkspaceError);
    });

    it('templates фильтрует по виду', () => {
        const { useCases } = setup();
        expect(useCases.templates().map((t) => t.key)).toEqual(['letter', 'deck']);
        expect(useCases.templates('presentation').map((t) => t.key)).toEqual(['deck']);
    });

    it('load возвращает файл своего чата и отклоняет чужой', async () => {
        const { drive, useCases, ctx } = setup();
        const mine = await drive.createEmpty({ title: 'a', kind: 'document', binding: bind('t1') });
        const foreign = await drive.createEmpty({
            title: 'b',
            kind: 'document',
            binding: bind('t2'),
        });
        expect((await useCases.load(ctx, mine.id)).id).toBe(mine.id);
        await expect(useCases.load(ctx, foreign.id)).rejects.toBeInstanceOf(
            ForeignRemoteDocumentError,
        );
    });

    it('loadForEdit: после исчерпания кругов проверки правка файла отклоняется', async () => {
        const t = setup();
        const file = await t.drive.createEmpty({
            title: 'F',
            kind: 'document',
            binding: bind('t1'),
        });
        await expect(t.useCases.loadForEdit(t.ctx, file.id, 'document')).resolves.toBeDefined();
        t.ledgers.for(t.ctx).recordCheck({
            fileId: file.id,
            version: file.version,
            report: VerificationReport.accepted({ reviewedPages: [1], totalPages: 1 }),
        });
        await expect(t.useCases.loadForEdit(t.ctx, file.id, 'document')).rejects.toThrow(
            VerificationRoundsExhaustedError,
        );
    });

    it('load отклоняет некорректный идентификатор', async () => {
        const { useCases, ctx } = setup();
        await expect(useCases.load(ctx, '../etc')).rejects.toBeInstanceOf(InvalidRemoteFileIdError);
    });
});
