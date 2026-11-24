import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
    EssayCheckInvalidInputError,
    EssayFileTooLargeError,
    EssayTextTooLongError,
} from '../../domain/errors';
import { readEssayForm } from './multipart-essay-form';

const MAX = 1024;

let server: http.Server;
let base: string;
let lastBytesReceived = 0;

beforeAll(async () => {
    server = http.createServer((req, res) => {
        let received = 0;
        req.on('data', (chunk: Buffer) => (received += chunk.length));
        readEssayForm(req, { maxFileBytes: MAX }).then(
            (form) => {
                lastBytesReceived = received;
                res.end(
                    JSON.stringify({
                        topic: form.topic,
                        text: form.text,
                        file: form.file && {
                            name: form.file.fileName,
                            size: form.file.buffer.length,
                        },
                    }),
                );
            },
            (error: unknown) => {
                lastBytesReceived = received;
                res.statusCode = 500;
                res.end(error instanceof Error ? error.name : 'unknown');
                if (!req.complete) {
                    req.unpipe();
                    req.resume();
                }
            },
        );
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
});

afterAll(() => {
    server.close();
});

async function post(form: FormData): Promise<{ status: number; body: string }> {
    const response = await fetch(base, { method: 'POST', body: form });
    return { status: response.status, body: await response.text() };
}

const ok = (result: { status: number; body: string }): Record<string, unknown> => {
    expect(result.status).toBe(200);
    return JSON.parse(result.body) as Record<string, unknown>;
};

describe('readEssayForm', () => {
    it('reads topic and text fields', async () => {
        const form = new FormData();
        form.set('topic', 'Тема сочинения');
        form.set('text', 'Текст сочинения');

        expect(ok(await post(form))).toEqual({ topic: 'Тема сочинения', text: 'Текст сочинения' });
    });

    it('reads a file with a UTF-8 name into memory', async () => {
        const form = new FormData();
        form.set('topic', 'Тема');
        form.set('file', new Blob([Buffer.alloc(100, 1)]), 'Сочинение.docx');

        expect(ok(await post(form))).toEqual({
            topic: 'Тема',
            file: { name: 'Сочинение.docx', size: 100 },
        });
    });

    it('does not report a file when the form has none', async () => {
        const form = new FormData();
        form.set('topic', 'Тема');

        expect(ok(await post(form)).file).toBeUndefined();
    });

    it('rejects a file over the limit with EssayFileTooLargeError and stops reading the body', async () => {
        const form = new FormData();
        form.set('topic', 'Тема');
        form.set('file', new Blob([Buffer.alloc(5 * 1024 * 1024, 1)]), 'big.pdf');

        const result = await post(form);

        expect(result).toEqual({ status: 500, body: EssayFileTooLargeError.name });
        expect(lastBytesReceived).toBeLessThan(5 * 1024 * 1024);
    });

    it('accepts a file of exactly the limit', async () => {
        const form = new FormData();
        form.set('file', new Blob([Buffer.alloc(MAX, 1)]), 'a.pdf');

        expect(ok(await post(form)).file).toEqual({ name: 'a.pdf', size: MAX });
    });

    it('rejects a second file with EssayCheckInvalidInputError', async () => {
        const form = new FormData();
        form.set('topic', 'Тема');
        form.append('file', new Blob(['a']), 'a.docx');
        form.append('file', new Blob(['b']), 'b.docx');

        expect(await post(form)).toEqual({
            status: 500,
            body: EssayCheckInvalidInputError.name,
        });
    });

    it('rejects an unknown text field', async () => {
        const form = new FormData();
        form.set('topic', 'Тема');
        form.set('extra', 'x');

        expect(await post(form)).toEqual({
            status: 500,
            body: EssayCheckInvalidInputError.name,
        });
    });

    it('rejects an unknown file field', async () => {
        const form = new FormData();
        form.set('attachment', new Blob(['a']), 'a.docx');

        expect(await post(form)).toEqual({
            status: 500,
            body: EssayCheckInvalidInputError.name,
        });
    });

    it('rejects a duplicated text field', async () => {
        const form = new FormData();
        form.append('topic', 'a');
        form.append('topic', 'b');

        expect(await post(form)).toEqual({
            status: 500,
            body: EssayCheckInvalidInputError.name,
        });
    });

    it('rejects a text field over the field size limit as too long', async () => {
        const form = new FormData();
        form.set('text', 'я'.repeat(600_000));

        expect(await post(form)).toEqual({ status: 500, body: EssayTextTooLongError.name });
    });

    it('rejects a body that is not multipart', async () => {
        const response = await fetch(base, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: '{}',
        });

        expect(response.status).toBe(500);
        expect(await response.text()).toBe(EssayCheckInvalidInputError.name);
    });
});
