import { describe, expect, it } from 'vitest';
import { AgentRunContext } from '../../../../../shared/agent-capability';
import { GoogleFilesUseCases } from '../../../application/google/google-files.use-cases';
import { VerificationLedgers } from '../../../application/google/verification-ledgers';
import { GoogleSheetsUseCases } from '../../../application/google/google-sheets.use-cases';
import { ForeignRemoteDocumentError, InvalidRemoteSpecError } from '../../../domain/errors';
import { ChatBinding } from '../../../domain/google/chat-binding';
import { DocumentTemplate, TemplateCatalog } from '../../../domain/google/document-template';
import type { SpreadsheetOperation } from '../../../domain/google/spreadsheet-operations';
import { type UserFilesPort } from '../../../domain/ports/user-files.port';
import { InMemoryGoogleDrive, InMemoryGoogleSheets } from '../../support/google-doubles';

const catalog = TemplateCatalog.of([
    DocumentTemplate.of({
        key: 'budget',
        kind: 'spreadsheet',
        fileId: 'x',
        title: 'Бюджет',
        purpose: 'p',
    }),
]);

const op: SpreadsheetOperation = {
    type: 'writeRange',
    sheet: 'Лист1',
    range: 'A1',
    values: [[{ text: 'a' }]],
};

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
function setup() {
    const drive = new InMemoryGoogleDrive();
    const sheets = new InMemoryGoogleSheets(drive);
    const ledgers = new VerificationLedgers(3);
    const files = new GoogleFilesUseCases(drive, {} as UserFilesPort, catalog, ledgers);
    const useCases = new GoogleSheetsUseCases(drive, sheets, files, catalog);
    const ctx = AgentRunContext.create({ userId: 'u1', threadId: 't1' });
    return { drive, sheets, useCases, ctx };
}

describe('GoogleSheetsUseCases', () => {
    it('create без шаблона делает пустую таблицу и применяет операции', async () => {
        const { sheets, useCases, ctx } = setup();
        const file = await useCases.create(ctx, { title: 'Т', operations: [op] });
        expect(file.kind).toBe('spreadsheet');
        expect(file.binding?.threadId).toBe('t1');
        expect(sheets.applied).toEqual([{ id: file.id, operations: [op] }]);
        expect(file.version).toBe(2);
    });

    it('create без операций не вызывает apply', async () => {
        const { sheets, useCases, ctx } = setup();
        await useCases.create(ctx, { title: 'Т', operations: [] });
        expect(sheets.applied).toHaveLength(0);
    });

    it('create из шаблона копирует его и применяет операции', async () => {
        const { drive, sheets, useCases, ctx } = setup();
        const file = await useCases.create(ctx, {
            title: 'Т',
            templateKey: 'budget',
            operations: [op],
        });
        expect(drive.files.get(file.id)?.templateKey).toBe('budget');
        expect(sheets.applied).toHaveLength(1);
    });

    it('apply применяет операции и возвращает актуальную версию', async () => {
        const { sheets, useCases, ctx } = setup();
        const file = await useCases.create(ctx, { title: 'Т', operations: [] });
        const updated = await useCases.apply(ctx, file.id, [op]);
        expect(updated.version).toBe(file.version + 1);
        expect(sheets.applied).toHaveLength(1);
    });

    it('read читает диапазон', async () => {
        const { sheets, useCases, ctx } = setup();
        const file = await useCases.create(ctx, { title: 'Т', operations: [] });
        sheets.values.set(file.id, [{ sheet: 'Лист1', sheetId: 0, rows: [['1', '2']] }]);
        expect((await useCases.read(ctx, file.id, 'A1:B1')).rows).toEqual([['1', '2']]);
    });

    it('чужая таблица отклоняется', async () => {
        const { drive, sheets, useCases, ctx } = setup();
        const foreign = await drive.createEmpty({
            title: 'x',
            kind: 'spreadsheet',
            binding: ChatBinding.of({ threadId: 't2', userId: 'u1', kind: 'spreadsheet' }),
        });
        await expect(useCases.apply(ctx, foreign.id, [op])).rejects.toBeInstanceOf(
            ForeignRemoteDocumentError,
        );
        await expect(useCases.read(ctx, foreign.id, 'A1')).rejects.toBeInstanceOf(
            ForeignRemoteDocumentError,
        );
        expect(sheets.applied).toHaveLength(0);
    });

    it('не-таблица отклоняется', async () => {
        const { drive, useCases, ctx } = setup();
        const doc = await drive.createEmpty({
            title: 'x',
            kind: 'document',
            binding: ChatBinding.of({ threadId: 't1', userId: 'u1', kind: 'document' }),
        });
        await expect(useCases.apply(ctx, doc.id, [op])).rejects.toBeInstanceOf(
            InvalidRemoteSpecError,
        );
        await expect(useCases.read(ctx, doc.id, 'A1')).rejects.toBeInstanceOf(
            InvalidRemoteSpecError,
        );
    });
});
