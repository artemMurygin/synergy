import { describe, expect, it } from 'vitest';
import { AgentRunContext } from '../../../../../shared/agent-capability';
import { GoogleDocsUseCases } from '../../../application/google/google-docs.use-cases';
import { GoogleFilesUseCases } from '../../../application/google/google-files.use-cases';
import { VerificationLedgers } from '../../../application/google/verification-ledgers';
import {
    ForeignRemoteDocumentError,
    InvalidRemoteSpecError,
    UnknownTemplateError,
} from '../../../domain/errors';
import { ChatBinding } from '../../../domain/google/chat-binding';
import { DocumentTemplate, TemplateCatalog } from '../../../domain/google/document-template';
import { type UserFilesPort } from '../../../domain/ports/user-files.port';
import { InMemoryGoogleDocs, InMemoryGoogleDrive } from '../../support/google-doubles';

const catalog = TemplateCatalog.of([
    DocumentTemplate.of({
        key: 'letter',
        kind: 'document',
        fileId: 'x',
        title: 'Письмо',
        purpose: 'p',
    }),
]);

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
function setup() {
    const drive = new InMemoryGoogleDrive();
    const docs = new InMemoryGoogleDocs(drive);
    const ledgers = new VerificationLedgers(3);
    const files = new GoogleFilesUseCases(drive, {} as UserFilesPort, catalog, ledgers);
    const useCases = new GoogleDocsUseCases(drive, docs, files, catalog);
    const ctx = AgentRunContext.create({ userId: 'u1', threadId: 't1' });
    return { drive, docs, useCases, ctx };
}

describe('GoogleDocsUseCases', () => {
    it('create из HTML импортирует документ с привязкой из ctx', async () => {
        const { drive, useCases, ctx } = setup();
        const file = await useCases.create(ctx, { title: 'Отчёт', html: '<h1>Привет</h1>' });
        expect(file.kind).toBe('document');
        expect(file.binding?.threadId).toBe('t1');
        expect(file.binding?.userId).toBe('u1');
        const stored = drive.files.get(file.id);
        expect(stored?.contentMime).toBe('text/html');
        expect(stored?.content.toString()).toBe('<h1>Привет</h1>');
    });

    it('create из шаблона копирует его и применяет replaceAll', async () => {
        const { drive, docs, useCases, ctx } = setup();
        // двойник копии не хранит текст — подготовим его после копирования через перехват
        const original = drive.copyTemplate.bind(drive);
        drive.copyTemplate = async (input) => {
            const file = await original(input);
            docs.texts.set(file.id, 'Здравствуйте, {{name}}');
            return file;
        };
        const file = await useCases.create(ctx, {
            title: 'Письмо',
            templateKey: 'letter',
            replacements: [{ find: '{{name}}', replace: 'Анна' }],
        });
        expect(drive.files.get(file.id)?.templateKey).toBe('letter');
        expect(docs.texts.get(file.id)).toBe('Здравствуйте, Анна');
        expect(file.binding?.threadId).toBe('t1');
    });

    it('create отклоняет неизвестный шаблон и неверное сочетание html/templateKey', async () => {
        const { useCases, ctx } = setup();
        await expect(
            useCases.create(ctx, { title: 't', templateKey: 'nope' }),
        ).rejects.toBeInstanceOf(UnknownTemplateError);
        await expect(useCases.create(ctx, { title: 't' })).rejects.toBeInstanceOf(
            InvalidRemoteSpecError,
        );
        await expect(
            useCases.create(ctx, { title: 't', html: '<p>a</p>', templateKey: 'letter' }),
        ).rejects.toBeInstanceOf(InvalidRemoteSpecError);
    });

    it('create отклоняет HTML с внешними картинками', async () => {
        const { useCases, ctx } = setup();
        await expect(
            useCases.create(ctx, { title: 't', html: '<img src="https://evil/x.png">' }),
        ).rejects.toBeInstanceOf(InvalidRemoteSpecError);
    });

    it('rewrite сохраняет fileId и повышает версию', async () => {
        const { drive, useCases, ctx } = setup();
        const file = await useCases.create(ctx, { title: 'a', html: '<p>1</p>' });
        const rewritten = await useCases.rewrite(ctx, file.id, '<p>2</p>');
        expect(rewritten.id).toBe(file.id);
        expect(rewritten.version).toBe(file.version + 1);
        expect(drive.files.get(file.id)?.content.toString()).toBe('<p>2</p>');
    });

    it('replace возвращает число замен', async () => {
        const { docs, useCases, ctx } = setup();
        const file = await useCases.create(ctx, { title: 'a', html: '<p>1</p>' });
        docs.texts.set(file.id, 'cat cat');
        const result = await useCases.replace(ctx, file.id, [{ find: 'cat', replace: 'dog' }]);
        expect(result.occurrences).toBe(2);
    });

    it('read отдаёт текст с отступом', async () => {
        const { docs, useCases, ctx } = setup();
        const file = await useCases.create(ctx, { title: 'a', html: '<p>1</p>' });
        docs.texts.set(file.id, 'abcdef');
        expect((await useCases.read(ctx, file.id, 2)).text).toBe('cdef');
    });

    it('чужой файл отклоняется во всех правках', async () => {
        const { drive, useCases, ctx } = setup();
        const foreign = await drive.createEmpty({
            title: 'x',
            kind: 'document',
            binding: ChatBinding.of({ threadId: 't2', userId: 'u1', kind: 'document' }),
        });
        await expect(useCases.rewrite(ctx, foreign.id, '<p>a</p>')).rejects.toBeInstanceOf(
            ForeignRemoteDocumentError,
        );
        await expect(
            useCases.replace(ctx, foreign.id, [{ find: 'a', replace: 'b' }]),
        ).rejects.toBeInstanceOf(ForeignRemoteDocumentError);
        await expect(useCases.read(ctx, foreign.id)).rejects.toBeInstanceOf(
            ForeignRemoteDocumentError,
        );
    });

    it('не-документ отклоняется', async () => {
        const { drive, useCases, ctx } = setup();
        const sheet = await drive.createEmpty({
            title: 'x',
            kind: 'spreadsheet',
            binding: ChatBinding.of({ threadId: 't1', userId: 'u1', kind: 'spreadsheet' }),
        });
        await expect(useCases.rewrite(ctx, sheet.id, '<p>a</p>')).rejects.toBeInstanceOf(
            InvalidRemoteSpecError,
        );
    });
});
