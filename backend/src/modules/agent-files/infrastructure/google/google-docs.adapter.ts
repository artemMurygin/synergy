import type { docs_v1 } from 'googleapis/build/src/apis/docs';
import type { drive_v3 } from 'googleapis/build/src/apis/drive';
import type { RemoteFileId } from '../../domain/google/remote-file-id';
import type { TextReplacement } from '../../domain/google/text-replacement';
import { GoogleDocsPort } from '../../domain/ports/google-docs.port';
import { GOOGLE_EXPENSIVE_READS, withGoogleRetry, type GoogleRetryOptions } from './google-retry';

export type DocsClient = Pick<docs_v1.Docs, 'documents'>;
export type DocsDriveClient = Pick<drive_v3.Drive, 'files'>;

export interface GoogleDocsAdapterOptions {
    docs: DocsClient;
    drive: DocsDriveClient;
    retry: GoogleRetryOptions;
}

const MARKDOWN_MIME = 'text/markdown';

/** Адаптер Google Docs: точечные замены (`replaceAllText`) и чтение текста через экспорт Drive. */
export class GoogleDocsAdapter extends GoogleDocsPort {
    constructor(private readonly options: GoogleDocsAdapterOptions) {
        super();
    }

    async replaceAll(input: {
        id: RemoteFileId;
        replacements: TextReplacement[];
    }): Promise<{ occurrences: number }> {
        if (input.replacements.length === 0) return { occurrences: 0 };
        const response = await withGoogleRetry(
            () =>
                this.options.docs.documents.batchUpdate({
                    documentId: input.id,
                    requestBody: {
                        requests: input.replacements.map((item) => ({
                            replaceAllText: {
                                containsText: { text: item.find, matchCase: item.matchCase },
                                replaceText: item.replace,
                            },
                        })),
                    },
                }),
            this.options.retry,
        );
        let occurrences = 0;
        for (const reply of response.data.replies ?? [])
            occurrences += reply.replaceAllText?.occurrencesChanged ?? 0;
        return { occurrences };
    }

    async readText(input: {
        id: RemoteFileId;
        offset: number;
        limit: number;
    }): Promise<{ text: string; nextOffset?: number }> {
        const full = await GOOGLE_EXPENSIVE_READS.run(async () => {
            const response = await withGoogleRetry(
                () =>
                    this.options.drive.files.export(
                        { fileId: input.id, mimeType: MARKDOWN_MIME },
                        { responseType: 'arraybuffer' },
                    ),
                this.options.retry,
            );
            return Buffer.from(response.data as ArrayBuffer).toString('utf8');
        });
        if (input.offset >= full.length) return { text: '' };
        let end = Math.min(full.length, input.offset + input.limit);
        // Не режем суррогатную пару пополам.
        if (end < full.length) {
            const last = full.charCodeAt(end - 1);
            if (last >= 0xd800 && last <= 0xdbff && end - 1 > input.offset) end -= 1;
        }
        const text = full.slice(input.offset, end);
        return end < full.length ? { text, nextOffset: end } : { text };
    }
}
