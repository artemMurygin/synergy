import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { EssayCheckView } from '../../application/get-essay-check.use-case';
import { GetEssayCheckUseCase } from '../../application/get-essay-check.use-case';
import { RenderEssayCheckReportUseCase } from '../../application/render-essay-check-report.use-case';
import { SubmitEssayCheckUseCase } from '../../application/submit-essay-check.use-case';
import {
    EssayCheckInvalidInputError,
    EssayCheckNotFoundError,
    EssayCheckNotReadyError,
    EssayCheckRateLimitedError,
    EssayFileTooLargeError,
    EssayFileUnreadableError,
    EssayFileUnsupportedError,
    EssayTextTooLongError,
} from '../../domain/errors';
import { ESSAY_CHECK_SETTINGS } from '../../essay-check.tokens';
import {
    startHttpFixture,
    type HttpFixture,
} from '../../../files/interface/http/testing/http-fixture';
import { EssayCheckController } from './essay-check.controller';

const ID = '5f1c2d3e-4a5b-4c6d-8e7f-9a0b1c2d3e4f';
const MAX_FILE_BYTES = 1024;

const submit = { execute: vi.fn() };
const getCheck = { execute: vi.fn() };
const renderReport = { execute: vi.fn() };

const codeOf = async (response: Response): Promise<string> =>
    z.object({ code: z.string() }).parse(await response.json()).code;

function topicAndText(): FormData {
    const form = new FormData();
    form.set('topic', 'Тема');
    form.set('text', 'Слово один два три');
    return form;
}

const doneView: EssayCheckView = {
    id: ID,
    status: 'done',
    topic: 'Тема',
    createdAt: '2026-01-10T10:00:00.000Z',
    completedAt: '2026-01-10T10:01:00.000Z',
    reportUrl: `/essay-checks/${ID}/report.pdf`,
    result: {
        verdict: 'Зачет',
        wordCount: 300,
        summary: 'Итог.',
        requirements: [
            { name: 'Требование №1', description: 'Объём', comment: 'ок', verdict: 'Зачет' },
            {
                name: 'Требование №2',
                description: 'Самостоятельность',
                comment: 'ок',
                verdict: 'Зачет',
            },
        ],
        criteria: ['К1', 'К2', 'К3', 'К4', 'К5'].map((name) => ({
            name,
            description: 'описание',
            comment: 'ок',
            verdict: 'Зачет' as const,
        })),
        recommendations: ['Совет'],
    },
};

describe('EssayCheckController', () => {
    let fixture: HttpFixture;

    beforeAll(async () => {
        fixture = await startHttpFixture({
            controllers: [EssayCheckController],
            providers: [
                { provide: SubmitEssayCheckUseCase, useValue: submit },
                { provide: GetEssayCheckUseCase, useValue: getCheck },
                { provide: RenderEssayCheckReportUseCase, useValue: renderReport },
                { provide: ESSAY_CHECK_SETTINGS, useValue: { maxFileBytes: MAX_FILE_BYTES } },
            ],
        });
    });
    afterAll(async () => {
        await fixture.app.close();
    });
    beforeEach(() => {
        vi.resetAllMocks();
    });

    const post = (form: FormData): Promise<Response> =>
        fetch(`${fixture.base}/essay-checks`, { method: 'POST', body: form });

    describe('POST /essay-checks', () => {
        it('answers 202 with id and status without a token', async () => {
            submit.execute.mockResolvedValue({ id: ID, status: 'queued' });

            const response = await post(topicAndText());

            expect(response.status).toBe(202);
            expect(await response.json()).toEqual({ id: ID, status: 'queued' });
            expect(submit.execute).toHaveBeenCalledWith(
                expect.objectContaining({ topic: 'Тема', text: 'Слово один два три' }),
            );
        });

        it('passes the uploaded file to the use case', async () => {
            submit.execute.mockResolvedValue({ id: ID, status: 'queued' });
            const form = new FormData();
            form.set('topic', 'Тема');
            form.set('file', new Blob([Buffer.alloc(10, 1)]), 'Сочинение.docx');

            await post(form);

            const [input] = submit.execute.mock.calls[0] as [
                { file: { buffer: Buffer; fileName: string }; text?: string },
            ];
            expect(input.file.fileName).toBe('Сочинение.docx');
            expect(input.file.buffer.length).toBe(10);
            expect(input.text).toBeUndefined();
        });

        it('takes the client IP from X-Forwarded-For when TRUST_PROXY is set', async () => {
            submit.execute.mockResolvedValue({ id: ID, status: 'queued' });
            const express = fixture.app.getHttpAdapter().getInstance() as {
                set(key: string, value: unknown): void;
            };
            express.set('trust proxy', true);

            await fetch(`${fixture.base}/essay-checks`, {
                method: 'POST',
                body: topicAndText(),
                headers: { 'x-forwarded-for': '203.0.113.7' },
            });
            express.set('trust proxy', false);

            expect(submit.execute).toHaveBeenCalledWith(
                expect.objectContaining({ clientIp: '203.0.113.7' }),
            );
        });

        it.each([
            ['ESSAY_CHECK_INVALID_INPUT', new EssayCheckInvalidInputError(), 400],
            ['ESSAY_TEXT_TOO_LONG', new EssayTextTooLongError(), 400],
            ['ESSAY_FILE_TOO_LARGE', new EssayFileTooLargeError(), 413],
            ['ESSAY_FILE_UNSUPPORTED', new EssayFileUnsupportedError(), 415],
            ['ESSAY_FILE_UNREADABLE', new EssayFileUnreadableError(), 422],
        ])('maps %s to %i', async (code, error, status) => {
            submit.execute.mockRejectedValue(error);

            const response = await post(topicAndText());

            expect(response.status).toBe(status);
            expect(await codeOf(response)).toBe(code);
        });

        it('answers 429 with Retry-After', async () => {
            submit.execute.mockRejectedValue(new EssayCheckRateLimitedError(1800));

            const response = await post(topicAndText());

            expect(response.status).toBe(429);
            expect(response.headers.get('retry-after')).toBe('1800');
            expect(await codeOf(response)).toBe('ESSAY_CHECK_RATE_LIMITED');
        });

        it('answers 413 for a file over the limit without calling the use case', async () => {
            const form = new FormData();
            form.set('topic', 'Тема');
            form.set('file', new Blob([Buffer.alloc(MAX_FILE_BYTES + 1, 1)]), 'big.pdf');

            const response = await post(form);

            expect(response.status).toBe(413);
            expect(await codeOf(response)).toBe('ESSAY_FILE_TOO_LARGE');
            expect(submit.execute).not.toHaveBeenCalled();
        });

        it('answers 400 for a second file', async () => {
            const form = new FormData();
            form.set('topic', 'Тема');
            form.append('file', new Blob(['a']), 'a.docx');
            form.append('file', new Blob(['b']), 'b.docx');

            const response = await post(form);

            expect(response.status).toBe(400);
            expect(await codeOf(response)).toBe('ESSAY_CHECK_INVALID_INPUT');
        });

        it('answers 400 for a body that is not multipart', async () => {
            const response = await fetch(`${fixture.base}/essay-checks`, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: '{}',
            });

            expect(response.status).toBe(400);
            expect(await codeOf(response)).toBe('ESSAY_CHECK_INVALID_INPUT');
        });

        it('keeps unexpected failures as 500', async () => {
            submit.execute.mockRejectedValue(new Error('db down'));

            expect((await post(topicAndText())).status).toBe(500);
        });
    });

    describe('GET /essay-checks/:id', () => {
        it('answers 200 with the view per the response schema and no essay text', async () => {
            getCheck.execute.mockResolvedValue({ ...doneView, essay: 'секрет', extra: 1 });

            const response = await fetch(`${fixture.base}/essay-checks/${ID}`);
            const body = (await response.json()) as Record<string, unknown>;

            expect(response.status).toBe(200);
            expect(body).toEqual(doneView);
            expect(getCheck.execute).toHaveBeenCalledWith({ id: ID });
        });

        it('answers a queued check without result fields', async () => {
            getCheck.execute.mockResolvedValue({
                id: ID,
                status: 'queued',
                topic: 'Тема',
                createdAt: '2026-01-10T10:00:00.000Z',
            });

            const body = (await (await fetch(`${fixture.base}/essay-checks/${ID}`)).json()) as {
                status: string;
                result?: unknown;
            };

            expect(body.status).toBe('queued');
            expect(body.result).toBeUndefined();
        });

        it('answers a failed check with the error object', async () => {
            const failed = {
                id: ID,
                status: 'failed',
                topic: 'Тема',
                createdAt: '2026-01-10T10:00:00.000Z',
                error: { code: 'ESSAY_CHECK_FAILED', message: 'Не удалось' },
            };
            getCheck.execute.mockResolvedValue(failed);

            const response = await fetch(`${fixture.base}/essay-checks/${ID}`);

            expect(await response.json()).toEqual(failed);
        });

        it('answers 404 ESSAY_CHECK_NOT_FOUND for an unknown id', async () => {
            getCheck.execute.mockRejectedValue(new EssayCheckNotFoundError());

            const response = await fetch(`${fixture.base}/essay-checks/${randomUUID()}`);

            expect(response.status).toBe(404);
            expect(await codeOf(response)).toBe('ESSAY_CHECK_NOT_FOUND');
        });

        it('answers 404 ESSAY_CHECK_NOT_FOUND for an id that is not a UUID', async () => {
            const response = await fetch(`${fixture.base}/essay-checks/not-a-uuid`);

            expect(response.status).toBe(404);
            expect(await codeOf(response)).toBe('ESSAY_CHECK_NOT_FOUND');
            expect(getCheck.execute).not.toHaveBeenCalled();
        });
    });

    describe('GET /essay-checks/:id/report.pdf', () => {
        it('answers a PDF attachment with nosniff', async () => {
            renderReport.execute.mockResolvedValue({
                fileName: 'essay-check-2026-01-10.pdf',
                buffer: Buffer.from('%PDF-1.7 test'),
            });

            const response = await fetch(`${fixture.base}/essay-checks/${ID}/report.pdf`);

            expect(response.status).toBe(200);
            expect(response.headers.get('content-type')).toBe('application/pdf');
            expect(response.headers.get('content-disposition')).toContain(
                'attachment; filename="essay-check-2026-01-10.pdf"',
            );
            expect(response.headers.get('x-content-type-options')).toBe('nosniff');
            expect(Buffer.from(await response.arrayBuffer()).toString()).toBe('%PDF-1.7 test');
        });

        it('answers 409 ESSAY_CHECK_NOT_READY when the check is not done', async () => {
            renderReport.execute.mockRejectedValue(new EssayCheckNotReadyError());

            const response = await fetch(`${fixture.base}/essay-checks/${ID}/report.pdf`);

            expect(response.status).toBe(409);
            expect(await codeOf(response)).toBe('ESSAY_CHECK_NOT_READY');
        });

        it('answers 404 ESSAY_CHECK_NOT_FOUND', async () => {
            renderReport.execute.mockRejectedValue(new EssayCheckNotFoundError());

            const response = await fetch(`${fixture.base}/essay-checks/${ID}/report.pdf`);

            expect(response.status).toBe(404);
            expect(await codeOf(response)).toBe('ESSAY_CHECK_NOT_FOUND');
        });

        it('answers 404 for an id that is not a UUID', async () => {
            const response = await fetch(`${fixture.base}/essay-checks/xyz/report.pdf`);

            expect(response.status).toBe(404);
            expect(renderReport.execute).not.toHaveBeenCalled();
        });
    });
});
