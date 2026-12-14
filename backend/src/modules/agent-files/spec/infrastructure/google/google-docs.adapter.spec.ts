/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/explicit-function-return-type -- двойники Google API */
import { describe, expect, it } from 'vitest';
import { RemoteFileId } from '../../../domain/google/remote-file-id';
import { TextReplacement } from '../../../domain/google/text-replacement';
import {
    GoogleDocsAdapter,
    type DocsClient,
    type DocsDriveClient,
} from '../../../infrastructure/google/google-docs.adapter';

const id = RemoteFileId.of('doc1');
const retry = { maxRetries: 0, sleep: () => Promise.resolve() };

function setup(markdown = '', replies: unknown[] = []) {
    const batches: any[] = [];
    const exports: any[] = [];
    const docs = {
        documents: {
            batchUpdate: (params: any) => {
                batches.push(params);
                return Promise.resolve({ data: { replies } });
            },
        },
    } as unknown as DocsClient;
    const drive = {
        files: {
            export: (params: any, options: any) => {
                exports.push({ params, options });
                return Promise.resolve({ data: Buffer.from(markdown, 'utf8') });
            },
        },
    } as unknown as DocsDriveClient;
    return { adapter: new GoogleDocsAdapter({ docs, drive, retry }), batches, exports };
}

describe('GoogleDocsAdapter.replaceAll', () => {
    it('делает один batchUpdate с replaceAllText на каждую замену и суммирует occurrencesChanged', async () => {
        const { adapter, batches } = setup('', [
            { replaceAllText: { occurrencesChanged: 2 } },
            { replaceAllText: { occurrencesChanged: 3 } },
            { replaceAllText: {} },
        ]);
        const result = await adapter.replaceAll({
            id,
            replacements: [
                TextReplacement.of({ find: '{{a}}', replace: 'A', matchCase: true }),
                TextReplacement.of({ find: '{{b}}', replace: 'B' }),
                TextReplacement.of({ find: '{{c}}', replace: 'C' }),
            ],
        });
        expect(result).toEqual({ occurrences: 5 });
        expect(batches).toHaveLength(1);
        expect(batches[0].documentId).toBe('doc1');
        expect(batches[0].requestBody.requests).toEqual([
            {
                replaceAllText: {
                    containsText: { text: '{{a}}', matchCase: true },
                    replaceText: 'A',
                },
            },
            {
                replaceAllText: {
                    containsText: { text: '{{b}}', matchCase: false },
                    replaceText: 'B',
                },
            },
            {
                replaceAllText: {
                    containsText: { text: '{{c}}', matchCase: false },
                    replaceText: 'C',
                },
            },
        ]);
    });

    it('без замен не обращается к Google', async () => {
        const { adapter, batches } = setup();
        expect(await adapter.replaceAll({ id, replacements: [] })).toEqual({ occurrences: 0 });
        expect(batches).toHaveLength(0);
    });
});

describe('GoogleDocsAdapter.readText', () => {
    it('экспортирует text/markdown и отдаёт кусок с nextOffset', async () => {
        const { adapter, exports } = setup('0123456789');
        const result = await adapter.readText({ id, offset: 2, limit: 5 });
        expect(result).toEqual({ text: '23456', nextOffset: 7 });
        expect(exports[0].params).toMatchObject({ fileId: 'doc1', mimeType: 'text/markdown' });
    });

    it('на последнем куске nextOffset не задан', async () => {
        const { adapter } = setup('0123456789');
        const result = await adapter.readText({ id, offset: 5, limit: 100 });
        expect(result).toEqual({ text: '56789' });
        expect(result).not.toHaveProperty('nextOffset');
    });

    it('offset за концом даёт пустой текст', async () => {
        const { adapter } = setup('abc');
        expect(await adapter.readText({ id, offset: 50, limit: 10 })).toEqual({ text: '' });
    });
});
