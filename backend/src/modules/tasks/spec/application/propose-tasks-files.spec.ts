import { beforeEach, describe, expect, it } from 'vitest';
import {
    FakeMeetingRecordings,
    FakeUserDirectory,
    InMemoryTaskBatchDraftRepository,
    SnapshotTransactionRunner,
    fakeClock,
} from '../../application/test-doubles';
import { ProposeTasksUseCase } from '../../application/propose-tasks.use-case';
import { Actor } from '../../domain/actor';
import { DraftFileExpiredError, DraftFileNotFoundError } from '../../domain/task-batch-errors';
import { FakeChatFiles, type FakeChatFile } from '../support/fake-chat-files';

const me = Actor.of('me');
const THREAD = 'thread-1';

const chatFile = (id: string, overrides: Partial<FakeChatFile> = {}): FakeChatFile => ({
    fileId: id,
    name: `${id}.pdf`,
    mediaType: 'application/pdf',
    sizeBytes: 5,
    status: 'active',
    ownerId: 'me',
    content: 'x',
    ...overrides,
});

let drafts: InMemoryTaskBatchDraftRepository;
let chatFiles: FakeChatFiles;
let useCase: ProposeTasksUseCase;

beforeEach(() => {
    drafts = new InMemoryTaskBatchDraftRepository();
    chatFiles = new FakeChatFiles();
    const directory = new FakeUserDirectory([{ id: 'me', login: 'me' }]);
    useCase = new ProposeTasksUseCase(
        drafts,
        directory,
        new FakeMeetingRecordings(),
        fakeClock,
        new SnapshotTransactionRunner([drafts]),
        chatFiles,
    );
});

describe('ProposeTasksUseCase: файлы', () => {
    it('кладёт DraftFile с именами в черновик и показывает имена в карточке', async () => {
        chatFiles.files.push(chatFile('f1'), chatFile('f2'));
        const { draftId, cards } = await useCase.execute(me, {
            threadId: THREAD,
            items: [{ title: 'A', fileIds: ['f1', 'f2'] }, { title: 'B' }],
        });
        expect(cards.map((c) => c.files)).toEqual([['f1.pdf', 'f2.pdf'], []]);
        const saved = drafts.byId.get(draftId);
        expect(saved?.items[0]?.files).toEqual([
            { fileId: 'f1', name: 'f1.pdf' },
            { fileId: 'f2', name: 'f2.pdf' },
        ]);
        expect(chatFiles.findOwned).toHaveBeenCalledWith(
            'me',
            expect.arrayContaining(['f1', 'f2']),
        );
    });

    it('чужой файл: «файл не найден: <id>», черновик не сохраняется', async () => {
        chatFiles.files.push(chatFile('f1', { ownerId: 'other' }));
        const error = await useCase
            .execute(me, { threadId: THREAD, items: [{ title: 'A', fileIds: ['f1'] }] })
            .catch((e: unknown) => e);
        expect(error).toBeInstanceOf(DraftFileNotFoundError);
        expect((error as Error).message).toBe('файл не найден: f1');
        expect(drafts.byId.size).toBe(0);
    });

    it('несуществующий id: «файл не найден: <id>»', async () => {
        await expect(
            useCase.execute(me, { threadId: THREAD, items: [{ title: 'A', fileIds: ['nope'] }] }),
        ).rejects.toThrow('файл не найден: nope');
        expect(drafts.byId.size).toBe(0);
    });

    it('истёкший файл: «срок хранения истёк: <имя>»', async () => {
        chatFiles.files.push(chatFile('f1', { name: 'Договор.pdf', status: 'expired' }));
        const error = await useCase
            .execute(me, { threadId: THREAD, items: [{ title: 'A', fileIds: ['f1'] }] })
            .catch((e: unknown) => e);
        expect(error).toBeInstanceOf(DraftFileExpiredError);
        expect((error as Error).message).toBe('срок хранения истёк: Договор.pdf');
        expect(drafts.byId.size).toBe(0);
    });

    it('без fileIds порт не вызывается', async () => {
        const { cards } = await useCase.execute(me, {
            threadId: THREAD,
            items: [{ title: 'A' }],
        });
        expect(cards[0]?.files).toEqual([]);
        expect(chatFiles.findOwned).not.toHaveBeenCalled();
    });
});
