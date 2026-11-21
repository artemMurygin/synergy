import { beforeEach, describe, expect, it } from 'vitest';
import { DownloadLinksUnavailableError } from '../../files/application/errors';
import {
    RequestAttachmentGoneError,
    RequestAttachmentNotFoundError,
    RequestAttachmentNotOwnedError,
    RequestNotFoundError,
} from '../domain/errors';
import { IdeaRequest } from '../domain/idea-request';
import { EffortHours } from '../domain/effort-hours';
import { Frequency } from '../domain/frequency';
import { RequestTitle } from '../domain/request-title';
import { CreateRequestAttachmentLinkUseCase } from './create-request-attachment-link.use-case';
import { DeleteRequestAttachmentUseCase } from './delete-request-attachment.use-case';
import { createPortalFixture, NOW, sampleIdeaFields, type PortalFixture } from './test-doubles';

const AUTHOR = 'author-1';
const OTHER = 'employee-2';
const DEV = 'dev-1';
const FILE = 'file-1';
const FILE_2 = 'file-2';
const REQUEST = 'request-1';

interface Setup extends PortalFixture {
    link: CreateRequestAttachmentLinkUseCase;
    remove: DeleteRequestAttachmentUseCase;
}

function setup(): Setup {
    const fx = createPortalFixture();
    return {
        ...fx,
        link: new CreateRequestAttachmentLinkUseCase(fx.requestQuery, fx.attachmentFiles),
        remove: new DeleteRequestAttachmentUseCase(
            fx.requests,
            fx.attachmentFiles,
            fx.transactions,
        ),
    };
}

function seed(fx: PortalFixture, id = REQUEST, files: string[] = [FILE, FILE_2]): IdeaRequest {
    const request = IdeaRequest.create({
        id,
        authorId: AUTHOR,
        title: RequestTitle.of('Сводка'),
        ...sampleIdeaFields(files),
        frequency: Frequency.of(1, 'week'),
        minutesPerRun: 10,
        peopleCount: 1,
        now: NOW,
    });
    fx.requests.byId.set(id, request);
    return request;
}

describe('CreateRequestAttachmentLinkUseCase', () => {
    let fx: Setup;
    beforeEach(() => {
        fx = setup();
        seed(fx);
        seed(fx, 'request-2', ['foreign-file']);
    });

    it('отдаёт ссылку автору и разработчику', async () => {
        const base = { requestId: REQUEST, fileId: FILE };
        const asAuthor = await fx.link.execute({ ...base, actorId: AUTHOR, roles: [] });
        const asDev = await fx.link.execute({ ...base, actorId: DEV, roles: ['developer'] });
        expect(asAuthor.url).toContain(FILE);
        expect(asDev.url).toContain(FILE);
    });

    it('посторонний сотрудник, несуществующая заявка и файл другой заявки дают 404', async () => {
        await expect(
            fx.link.execute({ actorId: OTHER, roles: [], requestId: REQUEST, fileId: FILE }),
        ).rejects.toBeInstanceOf(RequestNotFoundError);
        await expect(
            fx.link.execute({ actorId: AUTHOR, roles: [], requestId: 'nope', fileId: FILE }),
        ).rejects.toBeInstanceOf(RequestNotFoundError);
        await expect(
            fx.link.execute({
                actorId: AUTHOR,
                roles: [],
                requestId: REQUEST,
                fileId: 'foreign-file',
            }),
        ).rejects.toBeInstanceOf(RequestAttachmentNotFoundError);
    });

    it('пробрасывает 410 и 503 из порта', async () => {
        const input = { actorId: AUTHOR, roles: [], requestId: REQUEST, fileId: FILE };
        fx.attachmentFiles.linkError = new RequestAttachmentGoneError(FILE);
        await expect(fx.link.execute(input)).rejects.toBeInstanceOf(RequestAttachmentGoneError);
        fx.attachmentFiles.linkError = new DownloadLinksUnavailableError();
        await expect(fx.link.execute(input)).rejects.toBeInstanceOf(DownloadLinksUnavailableError);
    });
});

describe('DeleteRequestAttachmentUseCase', () => {
    let fx: Setup;
    beforeEach(() => {
        fx = setup();
    });

    it.each(['new', 'accepted'] as const)(
        'автор удаляет вложение заявки в статусе %s',
        async (status) => {
            const request = seed(fx);
            if (status === 'accepted') {
                request.take(DEV, NOW);
                request.accept('skill-1', EffortHours.of(8), DEV, NOW);
            }
            await fx.remove.execute({
                actorId: AUTHOR,
                roles: [],
                requestId: REQUEST,
                fileId: FILE,
            });
            expect(fx.requests.removed).toEqual([{ requestId: REQUEST, fileId: FILE }]);
            expect(fx.attachmentFiles.deleteCalls).toEqual([{ ownerId: AUTHOR, fileId: FILE }]);
            expect(fx.events.published).toEqual([]);
        },
    );

    it('разработчик получает 403, порт не вызывается', async () => {
        seed(fx);
        await expect(
            fx.remove.execute({
                actorId: DEV,
                roles: ['developer'],
                requestId: REQUEST,
                fileId: FILE,
            }),
        ).rejects.toBeInstanceOf(RequestAttachmentNotOwnedError);
        expect(fx.attachmentFiles.deleteCalls).toEqual([]);
        expect(fx.requests.removed).toEqual([]);
    });

    it('посторонний и несуществующая заявка дают 404', async () => {
        seed(fx);
        await expect(
            fx.remove.execute({ actorId: OTHER, roles: [], requestId: REQUEST, fileId: FILE }),
        ).rejects.toBeInstanceOf(RequestNotFoundError);
        await expect(
            fx.remove.execute({ actorId: AUTHOR, roles: [], requestId: 'nope', fileId: FILE }),
        ).rejects.toBeInstanceOf(RequestNotFoundError);
    });

    it('повторное удаление и чужой файл дают 404', async () => {
        seed(fx);
        const input = { actorId: AUTHOR, roles: [], requestId: REQUEST, fileId: FILE };
        await fx.remove.execute(input);
        await expect(fx.remove.execute(input)).rejects.toBeInstanceOf(
            RequestAttachmentNotFoundError,
        );
        await expect(fx.remove.execute({ ...input, fileId: 'foreign' })).rejects.toBeInstanceOf(
            RequestAttachmentNotFoundError,
        );
    });

    it('связь уже удалена параллельным запросом: 404, файл не трогается', async () => {
        seed(fx);
        // Снимок агрегата устарел: вложение в нём есть, а строки связи уже нет.
        fx.requests.removed.push({ requestId: REQUEST, fileId: FILE });
        await expect(
            fx.remove.execute({ actorId: AUTHOR, roles: [], requestId: REQUEST, fileId: FILE }),
        ).rejects.toMatchObject({ code: 'PORTAL_ATTACHMENT_NOT_FOUND', fileId: FILE });
        expect(fx.attachmentFiles.deleteCalls).toEqual([]);
    });

    it('ошибка хранилища откатывает удаление связи', async () => {
        seed(fx);
        fx.attachmentFiles.deleteError = new Error('s3 down');
        await expect(
            fx.remove.execute({ actorId: AUTHOR, roles: [], requestId: REQUEST, fileId: FILE }),
        ).rejects.toThrow('s3 down');
        expect(fx.requests.removed).toEqual([]);
    });
});
