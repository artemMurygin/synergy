import { beforeEach, describe, expect, it } from 'vitest';
import { FileAlreadyPinnedError, FileGoneError, FileKindNotPinnableError } from '../domain/errors';
import { FileDeletedEvent } from '../domain/events/file-deleted.event';
import { FileName } from '../domain/file-name';
import { MediaType } from '../domain/media-type';
import { StoredFile } from '../domain/stored-file';
import { CreateDownloadLinkUseCase } from './create-download-link.use-case';
import { CreateDownloadLinkForProcessingUseCase } from './create-download-link-for-processing.use-case';
import { DeletePinnedFileUseCase } from './delete-pinned-file.use-case';
import { DownloadLinksUnavailableError, FileNotFoundError } from './errors';
import { PinFilesUseCase } from './pin-files.use-case';
import {
    FakeClock,
    FakeDownloadTokens,
    FakeFilesSettings,
    InMemoryObjectStorage,
    InMemoryStoredFileRepository,
    InMemoryTransactionRunner,
    NOW,
    RecordingEventPublisher,
    silentLogger,
    testRetentionPolicy,
} from './test-doubles';

const OWNER = 'owner-1';
const STRANGER = 'owner-2';

describe('pinned files use cases', () => {
    let clock: FakeClock;
    let files: InMemoryStoredFileRepository;
    let storage: InMemoryObjectStorage;
    let transactions: InMemoryTransactionRunner;
    let events: RecordingEventPublisher;
    let tokens: FakeDownloadTokens;
    let settings: FakeFilesSettings;
    let sequence: number;

    beforeEach(() => {
        clock = new FakeClock();
        files = new InMemoryStoredFileRepository();
        storage = new InMemoryObjectStorage();
        transactions = new InMemoryTransactionRunner([files]);
        files.transactions = transactions;
        events = new RecordingEventPublisher(transactions);
        tokens = new FakeDownloadTokens(clock);
        settings = new FakeFilesSettings();
        sequence = 0;
    });

    function seed(mime: string, ownerId = OWNER): StoredFile {
        sequence += 1;
        const id = `file-${String(sequence)}`;
        const file = StoredFile.upload(
            {
                id,
                ownerId,
                name: FileName.of(mime.startsWith('image') ? 'схема.png' : 'Отчёт.pdf'),
                mediaType: MediaType.of(mime),
                sizeBytes: 5,
                storageKey: `files/${id}`,
                now: NOW,
            },
            testRetentionPolicy(),
        );
        file.pullDomainEvents();
        files.byId.set(id, file);
        storage.objects.set(file.storageKey, { content: Buffer.from('hello'), contentType: mime });
        return file;
    }

    describe('PinFilesUseCase', () => {
        let pin: PinFilesUseCase;

        beforeEach(() => {
            pin = new PinFilesUseCase(files, clock);
        });

        it('pins a document and an image in the input order with no expiry', async () => {
            const document = seed('application/pdf');
            const image = seed('image/png');

            const views = await transactions.run(() =>
                pin.execute({ ownerId: OWNER, fileIds: [image.id, document.id] }),
            );

            expect(views.map((view) => view.id)).toEqual([image.id, document.id]);
            expect(views.every((view) => view.pinned && view.expiresAt === null)).toBe(true);
            expect(files.byId.get(document.id)?.isPinned).toBe(true);
            expect(files.byId.get(image.id)?.retention.pinnedAt).toEqual(NOW);
            expect(files.lockedInTransaction).toEqual([true, true]);
        });

        it('locks the rows in sorted id order whatever the input order', async () => {
            const first = seed('application/pdf');
            const second = seed('application/pdf');
            const third = seed('image/png');

            const views = await transactions.run(() =>
                pin.execute({ ownerId: OWNER, fileIds: [third.id, first.id, second.id] }),
            );

            const locked = files.findByIdForUpdate.mock.calls.map(([id]) => id);
            expect(locked).toEqual([first.id, second.id, third.id]);
            expect(views.map((view) => view.id)).toEqual([third.id, first.id, second.id]);
        });

        it('saves nothing when the second file is foreign', async () => {
            const own = seed('application/pdf');
            const foreign = seed('application/pdf', STRANGER);

            await expect(
                transactions.run(() =>
                    pin.execute({ ownerId: OWNER, fileIds: [own.id, foreign.id] }),
                ),
            ).rejects.toBeInstanceOf(FileNotFoundError);
            expect(files.save).not.toHaveBeenCalled();
            expect(files.byId.get(own.id)?.isPinned).toBe(false);
        });

        it('gives FileNotFoundError for a missing file', async () => {
            await expect(
                transactions.run(() => pin.execute({ ownerId: OWNER, fileIds: ['missing'] })),
            ).rejects.toBeInstanceOf(FileNotFoundError);
        });

        it('gives FileGoneError for a deleted file', async () => {
            const file = seed('application/pdf');
            file.markDeleted(NOW, 'owner');

            await expect(
                transactions.run(() => pin.execute({ ownerId: OWNER, fileIds: [file.id] })),
            ).rejects.toBeInstanceOf(FileGoneError);
        });

        it('rejects a recording', async () => {
            const file = seed('audio/mpeg');

            await expect(
                transactions.run(() => pin.execute({ ownerId: OWNER, fileIds: [file.id] })),
            ).rejects.toBeInstanceOf(FileKindNotPinnableError);
            expect(files.save).not.toHaveBeenCalled();
        });

        it('rejects an already pinned file without saving the others', async () => {
            const first = seed('application/pdf');
            const second = seed('application/pdf');
            second.pin(NOW);

            await expect(
                transactions.run(() =>
                    pin.execute({ ownerId: OWNER, fileIds: [first.id, second.id] }),
                ),
            ).rejects.toBeInstanceOf(FileAlreadyPinnedError);
            expect(files.save).not.toHaveBeenCalled();
        });

        it('does not open its own transaction', async () => {
            const file = seed('application/pdf');

            await pin.execute({ ownerId: OWNER, fileIds: [file.id] });

            expect(transactions.commits).toBe(0);
        });
    });

    describe('DeletePinnedFileUseCase', () => {
        let remove: DeletePinnedFileUseCase;

        beforeEach(() => {
            remove = new DeletePinnedFileUseCase(
                files,
                storage,
                clock,
                transactions,
                events,
                silentLogger(),
            );
        });

        function seedPinned(): StoredFile {
            const file = seed('application/pdf');
            file.pin(NOW);
            return file;
        }

        it('deletes the object, marks the file deleted and publishes file.deleted', async () => {
            const file = seedPinned();
            clock.current = new Date(NOW.getTime() + 1000);

            await remove.execute({ ownerId: OWNER, fileId: file.id });

            expect(storage.objects.has(file.storageKey)).toBe(false);
            const saved = files.byId.get(file.id);
            expect(saved?.status).toBe('deleted');
            expect(saved?.deletedAt).toEqual(clock.current);
            expect(files.lockedInTransaction).toEqual([true]);
            const [event] = events.published;
            expect(event).toBeInstanceOf(FileDeletedEvent);
            if (!(event instanceof FileDeletedEvent)) return;
            expect(event.cause).toBe('owner');
        });

        it('gives FileNotFoundError for a foreign, missing or unpinned file', async () => {
            const pinned = seedPinned();
            const unpinned = seed('application/pdf');

            await expect(
                remove.execute({ ownerId: STRANGER, fileId: pinned.id }),
            ).rejects.toBeInstanceOf(FileNotFoundError);
            await expect(
                remove.execute({ ownerId: OWNER, fileId: 'missing' }),
            ).rejects.toBeInstanceOf(FileNotFoundError);
            await expect(
                remove.execute({ ownerId: OWNER, fileId: unpinned.id }),
            ).rejects.toBeInstanceOf(FileNotFoundError);
            expect(storage.delete).not.toHaveBeenCalled();
        });

        it('returns quietly for an already deleted file without touching storage', async () => {
            const file = seedPinned();
            await remove.execute({ ownerId: OWNER, fileId: file.id });
            storage.delete.mockClear();

            await expect(remove.execute({ ownerId: OWNER, fileId: file.id })).resolves.toBe(
                undefined,
            );
            expect(storage.delete).not.toHaveBeenCalled();
        });

        it('deletes the object only after the commit', async () => {
            const file = seedPinned();
            let deletedInTransaction: boolean | null = null;
            storage.delete.mockImplementationOnce((key: string) => {
                deletedInTransaction = transactions.isInTransaction();
                storage.objects.delete(key);
                return Promise.resolve();
            });

            await remove.execute({ ownerId: OWNER, fileId: file.id });

            expect(deletedInTransaction).toBe(false);
            expect(storage.objects.has(file.storageKey)).toBe(false);
        });

        it('keeps the object when the outer transaction rolls back', async () => {
            const file = seedPinned();

            await expect(
                transactions.run(async () => {
                    await remove.execute({ ownerId: OWNER, fileId: file.id });
                    throw new Error('entity save failed');
                }),
            ).rejects.toThrow('entity save failed');

            expect(storage.delete).not.toHaveBeenCalled();
            expect(storage.objects.has(file.storageKey)).toBe(true);
        });

        it('keeps the file deleted when the storage fails after the commit', async () => {
            const file = seedPinned();
            storage.delete.mockRejectedValueOnce(new Error('s3 down'));

            await expect(remove.execute({ ownerId: OWNER, fileId: file.id })).resolves.toBe(
                undefined,
            );
            await Promise.resolve();

            expect(storage.delete).toHaveBeenCalledWith(file.storageKey);
            expect(files.byId.get(file.id)?.status).toBe('deleted');
        });
    });

    describe('CreateDownloadLinkForProcessingUseCase', () => {
        let link: CreateDownloadLinkForProcessingUseCase;

        beforeEach(() => {
            link = new CreateDownloadLinkForProcessingUseCase(files, tokens, settings);
        });

        it('gives the same url format as CreateDownloadLinkUseCase, token on the fileId', async () => {
            const file = seed('application/pdf');
            file.pin(NOW);

            const result = await link.execute({ fileId: file.id });
            const regular = await new CreateDownloadLinkUseCase(files, tokens, settings).execute({
                ownerId: OWNER,
                fileId: file.id,
            });

            expect(result).toEqual(regular);
            expect(tokens.sign).toHaveBeenCalledWith(file.id, settings.downloadLinkTtlSec);
            expect(result.url).toMatch(new RegExp(`^/files/${file.id}/content\\?token=`));
        });

        it('gives FileNotFoundError for a missing or unpinned file', async () => {
            const unpinned = seed('application/pdf');

            await expect(link.execute({ fileId: 'missing' })).rejects.toBeInstanceOf(
                FileNotFoundError,
            );
            await expect(link.execute({ fileId: unpinned.id })).rejects.toBeInstanceOf(
                FileNotFoundError,
            );
        });

        it('gives FileGoneError for a deleted file', async () => {
            const file = seed('application/pdf');
            file.pin(NOW);
            file.markDeleted(NOW, 'owner', { viaEntity: true });

            await expect(link.execute({ fileId: file.id })).rejects.toBeInstanceOf(FileGoneError);
        });

        it('propagates DownloadLinksUnavailableError when there is no secret', async () => {
            const file = seed('application/pdf');
            file.pin(NOW);
            tokens.sign.mockImplementationOnce(() => {
                throw new DownloadLinksUnavailableError();
            });

            await expect(link.execute({ fileId: file.id })).rejects.toBeInstanceOf(
                DownloadLinksUnavailableError,
            );
        });
    });
});
