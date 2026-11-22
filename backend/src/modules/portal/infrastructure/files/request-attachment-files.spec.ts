import { describe, expect, it, vi } from 'vitest';
import {
    DownloadLinksUnavailableError,
    FileNotFoundError,
} from '../../../files/application/errors';
import type { CreateDownloadLinkForProcessingUseCase } from '../../../files/application/create-download-link-for-processing.use-case';
import type { DeletePinnedFileUseCase } from '../../../files/application/delete-pinned-file.use-case';
import type { PinFilesUseCase } from '../../../files/application/pin-files.use-case';
import {
    FileAlreadyPinnedError,
    FileGoneError,
    FileKindNotPinnableError,
} from '../../../files/domain/errors';
import {
    RequestAttachmentGoneError,
    RequestAttachmentInUseError,
    RequestAttachmentKindNotAllowedError,
    RequestAttachmentNotFoundError,
} from '../../domain/errors';
import { RequestAttachmentFiles } from './request-attachment-files';

function adapter(
    over: {
        pin?: unknown;
        del?: unknown;
        link?: unknown;
    } = {},
): {
    files: RequestAttachmentFiles;
    pin: ReturnType<typeof vi.fn>;
    del: ReturnType<typeof vi.fn>;
    link: ReturnType<typeof vi.fn>;
} {
    const pin = vi.fn(() => Promise.resolve([]));
    const del = vi.fn(() => Promise.resolve());
    const link = vi.fn(() =>
        Promise.resolve({ url: '/files/f1/content?token=t', expiresAt: new Date('2026-01-01') }),
    );
    if (over.pin !== undefined) pin.mockImplementation(over.pin as () => never);
    if (over.del !== undefined) del.mockImplementation(over.del as () => never);
    if (over.link !== undefined) link.mockImplementation(over.link as () => never);
    return {
        files: new RequestAttachmentFiles(
            { execute: pin } as unknown as PinFilesUseCase,
            { execute: del } as unknown as DeletePinnedFileUseCase,
            { execute: link } as unknown as CreateDownloadLinkForProcessingUseCase,
        ),
        pin,
        del,
        link,
    };
}

const reject = (error: Error) => (): Promise<never> => Promise.reject(error);

describe('RequestAttachmentFiles', () => {
    it('pin передаёт ownerId и порядок fileIds', async () => {
        const { files, pin } = adapter();
        await files.pin('u1', ['f2', 'f1']);
        expect(pin).toHaveBeenCalledWith({ ownerId: 'u1', fileIds: ['f2', 'f1'] });
    });

    it.each([
        [new FileNotFoundError('f1'), RequestAttachmentNotFoundError],
        [new FileGoneError('f1'), RequestAttachmentGoneError],
        [new FileKindNotPinnableError('f1', 'recording'), RequestAttachmentKindNotAllowedError],
        [new FileAlreadyPinnedError('f1'), RequestAttachmentInUseError],
    ])('pin переводит %s', async (error, expected) => {
        const { files } = adapter({ pin: reject(error) });
        await expect(files.pin('u1', ['f1'])).rejects.toBeInstanceOf(expected);
    });

    it('pin сохраняет fileId в переведённой ошибке', async () => {
        const { files } = adapter({ pin: reject(new FileGoneError('f9')) });
        await expect(files.pin('u1', ['f9'])).rejects.toMatchObject({ fileId: 'f9' });
    });

    it.each([
        ['KindNotAllowed', new FileKindNotPinnableError('f2', 'recording')],
        ['InUse', new FileAlreadyPinnedError('f2')],
    ])('pin кладёт в %s ровно один fileId виновного файла', async (_name, error) => {
        const { files } = adapter({ pin: reject(error) });
        await expect(files.pin('u1', ['f1', 'f2', 'f3'])).rejects.toMatchObject({ fileId: 'f2' });
    });

    it('pin пробрасывает прочие ошибки как есть', async () => {
        const boom = new Error('db down');
        const { files } = adapter({ pin: reject(boom) });
        await expect(files.pin('u1', ['f1'])).rejects.toBe(boom);
    });

    it('createDownloadLink отдаёт ссылку', async () => {
        const { files, link } = adapter();
        const result = await files.createDownloadLink('f1');
        expect(link).toHaveBeenCalledWith({ fileId: 'f1' });
        expect(result.url).toBe('/files/f1/content?token=t');
    });

    it('createDownloadLink переводит NotFound и Gone', async () => {
        await expect(
            adapter({ link: reject(new FileNotFoundError('f1')) }).files.createDownloadLink('f1'),
        ).rejects.toBeInstanceOf(RequestAttachmentNotFoundError);
        await expect(
            adapter({ link: reject(new FileGoneError('f1')) }).files.createDownloadLink('f1'),
        ).rejects.toBeInstanceOf(RequestAttachmentGoneError);
    });

    it('createDownloadLink пробрасывает DownloadLinksUnavailableError (503)', async () => {
        const error = new DownloadLinksUnavailableError();
        const { files } = adapter({ link: reject(error) });
        await expect(files.createDownloadLink('f1')).rejects.toBe(error);
    });

    it('delete передаёт ownerId и fileId, NotFound переводит', async () => {
        const ok = adapter();
        await ok.files.delete('u1', 'f1');
        expect(ok.del).toHaveBeenCalledWith({ ownerId: 'u1', fileId: 'f1' });
        await expect(
            adapter({ del: reject(new FileNotFoundError('f1')) }).files.delete('u1', 'f1'),
        ).rejects.toBeInstanceOf(RequestAttachmentNotFoundError);
    });

    it('delete пробрасывает ошибку хранилища', async () => {
        const boom = new Error('s3');
        await expect(adapter({ del: reject(boom) }).files.delete('u1', 'f1')).rejects.toBe(boom);
    });
});
