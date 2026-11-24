import type { IncomingMessage } from 'node:http';
import busboy from 'busboy';
import {
    EssayCheckInvalidInputError,
    EssayFileTooLargeError,
    EssayTextTooLongError,
} from '../../domain/errors';

export interface EssayForm {
    readonly topic?: string;
    readonly text?: string;
    readonly file?: { readonly buffer: Buffer; readonly fileName: string };
}

const TEXT_FIELDS = new Set(['topic', 'text']);
const FILE_FIELD = 'file';
/** The longest accepted essay is 30000 characters; the rest is cut by busboy and rejected as too long. */
const MAX_FIELD_BYTES = 512 * 1024;
const MAX_FIELDS = 10;
const MAX_PARTS = 20;

/**
 * Reads the multipart form of POST /essay-checks: `topic`, `text` and at most one `file`.
 * A file over `maxFileBytes` fails as soon as the limit is crossed; the rest of the body is not
 * buffered. The caller must drain the request after a rejection (see the controller).
 */
export function readEssayForm(
    request: IncomingMessage,
    options: { maxFileBytes: number },
): Promise<EssayForm> {
    return new Promise((resolve, reject) => {
        let parser: busboy.Busboy;
        try {
            parser = busboy({
                headers: request.headers,
                defParamCharset: 'utf8',
                limits: {
                    // busboy reports `limit` once the size is reached, so one extra byte tells "over" from "exact".
                    fileSize: options.maxFileBytes + 1,
                    fieldSize: MAX_FIELD_BYTES,
                    fields: MAX_FIELDS,
                    parts: MAX_PARTS,
                },
            });
        } catch {
            reject(new EssayCheckInvalidInputError('Expected a multipart/form-data body'));
            return;
        }

        const fields = new Map<string, string>();
        let file: { buffer: Buffer; fileName: string } | undefined;
        let fileSeen = false;
        let failed = false;
        const fail = (error: Error): void => {
            if (failed) return;
            failed = true;
            request.unpipe(parser);
            reject(error);
        };

        // busboy does not notice a dropped connection on its own.
        request.once('close', () => {
            if (!request.complete) {
                fail(new EssayCheckInvalidInputError('Upload was aborted by the client'));
                parser.destroy();
            }
        });

        parser.on('field', (name, value, info) => {
            if (!TEXT_FIELDS.has(name)) {
                fail(new EssayCheckInvalidInputError(`Unknown field "${name}"`));
                return;
            }
            if (fields.has(name)) {
                fail(new EssayCheckInvalidInputError(`Field "${name}" is repeated`));
                return;
            }
            if (info.valueTruncated) {
                fail(new EssayTextTooLongError());
                return;
            }
            fields.set(name, value);
        });

        parser.on('file', (name, stream, info) => {
            // A browser sends an empty file part when no file is chosen.
            if (name === FILE_FIELD && info.filename === undefined) {
                stream.resume();
                return;
            }
            if (name !== FILE_FIELD) {
                fail(new EssayCheckInvalidInputError(`Unknown field "${name}"`));
                stream.resume();
                return;
            }
            if (fileSeen) {
                fail(new EssayCheckInvalidInputError('Only one file is accepted'));
                stream.resume();
                return;
            }
            fileSeen = true;
            const fileName = info.filename ?? '';
            const chunks: Buffer[] = [];
            stream.on('data', (chunk: Buffer) => {
                if (!failed) chunks.push(chunk);
            });
            stream.on('limit', () => {
                chunks.length = 0;
                fail(new EssayFileTooLargeError());
                stream.resume();
            });
            stream.on('end', () => {
                if (failed) return;
                const buffer = Buffer.concat(chunks);
                // An empty file part with a name is treated like no file.
                if (buffer.length > 0) file = { buffer, fileName };
            });
        });

        parser.on('error', () => {
            fail(new EssayCheckInvalidInputError('Malformed multipart body'));
        });
        parser.on('close', () => {
            if (failed) return;
            resolve({
                ...(fields.has('topic') ? { topic: fields.get('topic') } : {}),
                ...(fields.has('text') ? { text: fields.get('text') } : {}),
                ...(file ? { file } : {}),
            });
        });

        request.pipe(parser);
    });
}
