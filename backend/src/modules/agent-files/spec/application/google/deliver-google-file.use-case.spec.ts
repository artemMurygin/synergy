import { describe, expect, it } from 'vitest';
import { AgentRunContext } from '../../../../../shared/agent-capability';
import { DeliverGoogleFileUseCase } from '../../../application/google/deliver-google-file.use-case';
import { GoogleFilesUseCases } from '../../../application/google/google-files.use-cases';
import { VerificationLedgers } from '../../../application/google/verification-ledgers';
import { PublishFileUseCase } from '../../../application/publish-file.use-case';
import { PublishedFileRegistries } from '../../../application/published-file-registry';
import { InMemoryWorkspaceStorage } from '../../../application/test-doubles';
import { WorkspaceFactory } from '../../../application/workspace-factory';
import {
    DocumentVerificationRequiredError,
    RemoteAccessDeniedError,
    RemoteServiceUnavailableError,
} from '../../../domain/errors';
import { ChatBinding } from '../../../domain/google/chat-binding';
import { TemplateCatalog } from '../../../domain/google/document-template';
import type { GoogleFileKind } from '../../../domain/google/google-file-kind';
import {
    UserFilesPort,
    type FindOwnedFileResult,
    type SaveDocumentInput,
    type UserFileRef,
} from '../../../domain/ports/user-files.port';
import { DocumentIssue } from '../../../domain/verification/document-issue';
import { VerificationReport } from '../../../domain/verification/verification-report';
import { WorkspaceLimits } from '../../../domain/workspace-limits';
import { FakeEmployeeEmail, InMemoryGoogleDrive } from '../../support/google-doubles';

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
function setup(emails: Record<string, string | null> = { u1: 'a@x.ru' }) {
    const drive = new InMemoryGoogleDrive();
    const storage = new InMemoryWorkspaceStorage();
    const factory = new WorkspaceFactory(
        storage,
        WorkspaceLimits.of({ maxFiles: 10, maxBytes: 1000 }),
    );
    const userFiles = new FakeUserFiles();
    const publish = new PublishFileUseCase(
        factory,
        storage,
        userFiles,
        new PublishedFileRegistries(),
    );
    const ledgers = new VerificationLedgers(3);
    const files = new GoogleFilesUseCases(
        drive,
        {} as UserFilesPort,
        TemplateCatalog.of([]),
        ledgers,
    );
    const useCase = new DeliverGoogleFileUseCase(
        files,
        drive,
        ledgers,
        new FakeEmployeeEmail(emails),
        publish,
        factory,
        storage,
    );
    const ctx = AgentRunContext.create({ userId: 'u1', threadId: 't1' });
    const create = async (kind: GoogleFileKind): Promise<string> => {
        const f = await drive.createEmpty({
            title: 'Отчёт',
            kind,
            binding: ChatBinding.of({ threadId: 't1', userId: 'u1', kind }),
        });
        drive.exports.set(`${f.id}:docx`, Buffer.from('d'));
        drive.exports.set(`${f.id}:xlsx`, Buffer.from('x'));
        drive.exports.set(`${f.id}:pptx`, Buffer.from('p'));
        drive.exports.set(`${f.id}:pdf`, Buffer.from('f'));
        return f.id;
    };
    const verify = (id: string, report: VerificationReport, version = 1): void => {
        ledgers.for(ctx).recordCheck({ fileId: id, version, report });
    };
    const accepted = VerificationReport.accepted({ reviewedPages: [1], totalPages: 1 });
    return { drive, userFiles, useCase, ctx, create, verify, accepted };
}

describe('DeliverGoogleFileUseCase', () => {
    it('непроверенный файл не выдаётся', async () => {
        const t = setup();
        const id = await t.create('document');
        await expect(t.useCase.execute(t.ctx, { fileId: id, link: true })).rejects.toThrow(
            DocumentVerificationRequiredError,
        );
    });

    it('изменённая после проверки версия не выдаётся', async () => {
        const t = setup();
        const id = await t.create('document');
        t.verify(id, t.accepted);
        t.drive.touch(id);
        await expect(t.useCase.execute(t.ctx, { fileId: id, link: true })).rejects.toThrow(
            'изменён и требует проверки',
        );
        expect(t.drive.files.get(id)?.permissions).toEqual([]);
    });

    it('выдаёт ссылку: writer по почте, экспорт docx по умолчанию, публикация вложением', async () => {
        const t = setup();
        const id = await t.create('document');
        t.verify(id, t.accepted);
        const r = await t.useCase.execute(t.ctx, { fileId: id, link: true });

        expect(t.drive.files.get(id)?.permissions).toEqual([{ email: 'a@x.ru', role: 'writer' }]);
        expect(r.webViewLink).toContain(id);
        expect(r.published).toEqual(['Отчёт.docx']);
        expect(r.linkUnavailableReason).toBeNull();
        expect(r.visualSkipped).toBe(false);
        expect(r.remainingIssues).toEqual([]);
        expect(t.userFiles.saved[0]?.buffer.toString()).toBe('d');
    });

    it('выдача прав поднимает version, но повторная выдача в том же запуске не требует проверки', async () => {
        const t = setup();
        const id = await t.create('document');
        t.verify(id, t.accepted);
        await t.useCase.execute(t.ctx, { fileId: id, link: true });
        expect((await t.drive.get(id as never)).version).toBe(2);
        const again = await t.useCase.execute(t.ctx, { fileId: id, link: true, formats: ['pdf'] });
        expect(again.published).toHaveLength(1);
    });

    it('форматы по умолчанию: таблица xlsx, презентация pptx; запрошенные форматы экспортируются', async () => {
        const t = setup();
        const sheet = await t.create('spreadsheet');
        const deck = await t.create('presentation');
        t.verify(sheet, t.accepted);
        t.verify(deck, t.accepted);
        expect((await t.useCase.execute(t.ctx, { fileId: sheet, link: false })).published).toEqual([
            'Отчёт.xlsx',
        ]);
        const r = await t.useCase.execute(t.ctx, {
            fileId: deck,
            formats: ['pptx', 'pdf'],
            link: false,
        });
        expect(r.published).toEqual(['Отчёт.pptx', 'Отчёт.pdf']);
        expect(t.userFiles.saved.at(-2)?.mediaType).toContain('presentationml');
    });

    it('link:false — без прав и ссылки', async () => {
        const t = setup();
        const id = await t.create('document');
        t.verify(id, t.accepted);
        const r = await t.useCase.execute(t.ctx, { fileId: id, link: false });
        expect(r.webViewLink).toBeNull();
        expect(r.linkUnavailableReason).toBeNull();
        expect(t.drive.files.get(id)?.permissions).toEqual([]);
        expect(r.published).toHaveLength(1);
    });

    it('нет почты: ссылка не отдаётся, причина указана, вложение опубликовано', async () => {
        const t = setup({ u1: null });
        const id = await t.create('document');
        t.verify(id, t.accepted);
        const r = await t.useCase.execute(t.ctx, { fileId: id, link: true });
        expect(r.webViewLink).toBeNull();
        expect(r.linkUnavailableReason).toContain('почта');
        expect(r.published).toHaveLength(1);
    });

    it('пустая почта считается неизвестной', async () => {
        const t = setup({ u1: '' });
        const id = await t.create('document');
        t.verify(id, t.accepted);
        const r = await t.useCase.execute(t.ctx, { fileId: id, link: true });
        expect(r.webViewLink).toBeNull();
        expect(r.linkUnavailableReason).toContain('почта');
    });

    it('сбой экспорта после выдачи права: ссылка всё равно возвращается с пояснением', async () => {
        const t = setup();
        const id = await t.create('presentation');
        t.verify(id, t.accepted);
        t.drive.exportError = new RemoteServiceUnavailableError('слишком велик');
        const r = await t.useCase.execute(t.ctx, { fileId: id, link: true });
        expect(r.webViewLink).not.toBeNull();
        expect(r.published).toEqual([]);
        expect(r.exportNote).toContain('только по ссылке');
    });

    it('сбой экспорта без ссылки остаётся ошибкой', async () => {
        const t = setup();
        const id = await t.create('document');
        t.verify(id, t.accepted);
        t.drive.exportError = new RemoteServiceUnavailableError('сбой');
        await expect(t.useCase.execute(t.ctx, { fileId: id, link: false })).rejects.toThrow('сбой');
    });

    it('отказ Google в праве: ссылка не отдаётся, вложение опубликовано', async () => {
        const t = setup();
        const id = await t.create('document');
        t.verify(id, t.accepted);
        t.drive.grantError = new RemoteAccessDeniedError('нет прав');
        const r = await t.useCase.execute(t.ctx, { fileId: id, link: true });
        expect(r.webViewLink).toBeNull();
        expect(r.linkUnavailableReason).toContain('отказал');
        expect(r.published).toHaveLength(1);
    });

    it('результат содержит оставшиеся замечания и пометку «внешний вид не проверен»', async () => {
        const t = setup();
        const id = await t.create('document');
        t.verify(
            id,
            VerificationReport.visualSkipped({
                reason: 'модель недоступна',
                totalPages: 1,
                issues: [
                    DocumentIssue.of({
                        source: 'deterministic',
                        kind: 'placeholder_marker',
                        page: 1,
                        location: null,
                        description: 'маркер',
                    }),
                ],
            }),
        );
        const r = await t.useCase.execute(t.ctx, { fileId: id, link: false });
        expect(r.visualSkipped).toBe(true);
        expect(r.visualNote).toContain('внешний вид не проверен');
        expect(r.remainingIssues).toHaveLength(1);
        expect(r.remainingIssues[0]).toContain('маркер');
    });
});
