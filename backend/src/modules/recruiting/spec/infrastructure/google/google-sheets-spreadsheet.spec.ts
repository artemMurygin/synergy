import { describe, expect, it, vi } from 'vitest';
import { SheetAccessDeniedError, SheetNotFoundError } from '../../../domain/errors';
import { SheetLink } from '../../../domain/sheet-link';
import { SheetTarget } from '../../../domain/sheet-target';
import {
    GoogleSheetsSpreadsheet,
    type SheetsClient,
} from '../../../infrastructure/google/google-sheets-spreadsheet';

const CREDENTIALS = {
    clientEmail: 'bot@project.iam.gserviceaccount.com',
    privateKey: '-----BEGIN PRIVATE KEY-----\\nKEY\\n-----END PRIVATE KEY-----\\n',
};

function target(overrides: Partial<Parameters<typeof SheetTarget.create>[0]> = {}): SheetTarget {
    return SheetTarget.create({
        spreadsheetId: 'sid',
        sheetId: 7,
        sheetTitle: "Отбор 'май'",
        linkColumn: 'A',
        summaryColumn: 'B',
        createHeaders: false,
        ...overrides,
    });
}

function fakeClient(): SheetsClient & {
    get: ReturnType<typeof vi.fn>;
    valuesGet: ReturnType<typeof vi.fn>;
    batchUpdate: ReturnType<typeof vi.fn>;
    append: ReturnType<typeof vi.fn>;
} {
    const get = vi.fn().mockResolvedValue({
        data: {
            sheets: [
                { properties: { sheetId: 0, title: 'Первый' } },
                { properties: { sheetId: 7, title: "Отбор 'май'" } },
            ],
        },
    });
    const valuesGet = vi.fn().mockResolvedValue({ data: { values: [['Ссылка', 'Саммари']] } });
    const batchUpdate = vi.fn().mockResolvedValue({ data: {} });
    const append = vi.fn().mockResolvedValue({ data: {} });
    return {
        get,
        valuesGet,
        batchUpdate,
        append,
        spreadsheets: {
            get,
            values: { get: valuesGet, batchUpdate, append },
        },
    };
}

function make(client: SheetsClient): GoogleSheetsSpreadsheet {
    return new GoogleSheetsSpreadsheet({ ...CREDENTIALS, createClient: () => client });
}

const LINK = 'https://docs.google.com/spreadsheets/d/sid/edit';

describe('GoogleSheetsSpreadsheet', () => {
    it('takes the service account email from the key', () => {
        expect(make(fakeClient()).serviceAccountEmail()).toBe(
            'bot@project.iam.gserviceaccount.com',
        );
        expect(
            new GoogleSheetsSpreadsheet({ clientEmail: '', privateKey: '' }).serviceAccountEmail(),
        ).toBeNull();
    });

    it('turns escaped line breaks of the private key into real ones', () => {
        const createClient = vi.fn((_key: { clientEmail: string; privateKey: string }) =>
            fakeClient(),
        );
        void new GoogleSheetsSpreadsheet({ ...CREDENTIALS, createClient })
            .readColumn(target(), 'A')
            .catch(() => undefined);
        expect(createClient).toHaveBeenCalledWith({
            clientEmail: 'bot@project.iam.gserviceaccount.com',
            privateKey: '-----BEGIN PRIVATE KEY-----\nKEY\n-----END PRIVATE KEY-----\n',
        });
    });

    it('describeSheet requests only sheets.properties and reads row 1 of the gid sheet', async () => {
        const client = fakeClient();
        const result = await make(client).describeSheet(SheetLink.parse(`${LINK}#gid=7`));
        expect(client.get).toHaveBeenCalledWith({
            spreadsheetId: 'sid',
            fields: 'sheets.properties',
        });
        expect(client.valuesGet).toHaveBeenCalledWith(
            expect.objectContaining({ spreadsheetId: 'sid', range: "'Отбор ''май'''!1:1" }),
        );
        expect(result).toEqual({
            spreadsheetId: 'sid',
            sheetId: 7,
            sheetTitle: "Отбор 'май'",
            headerRow: ['Ссылка', 'Саммари'],
        });
    });

    it('describeSheet takes the first sheet without gid and tolerates an empty row', async () => {
        const client = fakeClient();
        client.valuesGet.mockResolvedValue({ data: {} });
        const result = await make(client).describeSheet(SheetLink.parse(LINK));
        expect(result.sheetId).toBe(0);
        expect(result.headerRow).toEqual([]);
    });

    it('describeSheet throws SheetNotFoundError for an unknown gid', async () => {
        await expect(
            make(fakeClient()).describeSheet(SheetLink.parse(`${LINK}#gid=99`)),
        ).rejects.toBeInstanceOf(SheetNotFoundError);
    });

    it('maps 403 to SheetAccessDeniedError with the service account email', async () => {
        const client = fakeClient();
        client.get.mockRejectedValue({ code: 403 });
        const error = await make(client)
            .describeSheet(SheetLink.parse(LINK))
            .catch((e: unknown) => e);
        expect(error).toBeInstanceOf(SheetAccessDeniedError);
        expect((error as SheetAccessDeniedError).serviceAccountEmail).toBe(
            'bot@project.iam.gserviceaccount.com',
        );
    });

    it('maps 404 (response.status) to SheetNotFoundError', async () => {
        const client = fakeClient();
        client.get.mockRejectedValue({ response: { status: 404 } });
        await expect(make(client).describeSheet(SheetLink.parse(LINK))).rejects.toBeInstanceOf(
            SheetNotFoundError,
        );
    });

    it('rethrows other errors unchanged', async () => {
        const client = fakeClient();
        const boom = new Error('boom');
        client.get.mockRejectedValue(boom);
        await expect(make(client).describeSheet(SheetLink.parse(LINK))).rejects.toBe(boom);
    });

    it('readColumn returns the flattened column values', async () => {
        const client = fakeClient();
        client.valuesGet.mockResolvedValue({ data: { values: [['Ссылка'], ['u1'], [], ['u2']] } });
        const values = await make(client).readColumn(target(), 'A');
        expect(client.valuesGet).toHaveBeenCalledWith(
            expect.objectContaining({ range: "'Отбор ''май'''!A:A" }),
        );
        expect(values).toEqual(['Ссылка', 'u1', '', 'u2']);
    });

    it('readColumn maps 403 to SheetAccessDeniedError', async () => {
        const client = fakeClient();
        client.valuesGet.mockRejectedValue({ code: 403 });
        await expect(make(client).readColumn(target(), 'A')).rejects.toBeInstanceOf(
            SheetAccessDeniedError,
        );
    });

    it('writeHeaders writes both headers into row 1 as RAW', async () => {
        const client = fakeClient();
        await make(client).writeHeaders(target({ linkColumn: 'C', summaryColumn: 'D' }));
        expect(client.batchUpdate).toHaveBeenCalledWith({
            spreadsheetId: 'sid',
            requestBody: {
                valueInputOption: 'RAW',
                data: [
                    { range: "'Отбор ''май'''!C1", values: [['Ссылка']] },
                    { range: "'Отбор ''май'''!D1", values: [['Саммари']] },
                ],
            },
        });
    });

    it('appendRows appends with INSERT_ROWS and RAW over the link..summary range', async () => {
        const client = fakeClient();
        await make(client).appendRows(target(), [
            { link: 'u1', summary: 's1' },
            { link: 'u2', summary: 's2' },
        ]);
        expect(client.append).toHaveBeenCalledTimes(1);
        expect(client.append).toHaveBeenCalledWith({
            spreadsheetId: 'sid',
            range: "'Отбор ''май'''!A:B",
            valueInputOption: 'RAW',
            insertDataOption: 'INSERT_ROWS',
            requestBody: {
                values: [
                    ['u1', 's1'],
                    ['u2', 's2'],
                ],
            },
        });
    });

    it('appendRows fills the gap between non-adjacent columns', async () => {
        const client = fakeClient();
        await make(client).appendRows(target({ linkColumn: 'A', summaryColumn: 'C' }), [
            { link: 'u1', summary: 's1' },
        ]);
        const call = client.append.mock.calls[0][0] as {
            range: string;
            requestBody: { values: string[][] };
        };
        expect(call.range).toBe("'Отбор ''май'''!A:C");
        expect(call.requestBody.values).toEqual([['u1', '', 's1']]);
    });

    it('appendRows with no rows does not call the API', async () => {
        const client = fakeClient();
        await make(client).appendRows(target(), []);
        expect(client.append).not.toHaveBeenCalled();
    });

    it('maps 404 on append to SheetNotFoundError', async () => {
        const client = fakeClient();
        client.append.mockRejectedValue({ code: 404 });
        await expect(
            make(client).appendRows(target(), [{ link: 'u', summary: 's' }]),
        ).rejects.toBeInstanceOf(SheetNotFoundError);
    });
});
