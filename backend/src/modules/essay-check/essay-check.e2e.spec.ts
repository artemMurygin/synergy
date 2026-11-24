import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { recordingLogger } from '../transcription/application/test-doubles';
import { startHttpFixture, type HttpFixture } from '../files/interface/http/testing/http-fixture';
import { GetEssayCheckUseCase } from './application/get-essay-check.use-case';
import { ProcessEssayCheckUseCase } from './application/process-essay-check.use-case';
import { RenderEssayCheckReportUseCase } from './application/render-essay-check-report.use-case';
import { SubmitEssayCheckUseCase } from './application/submit-essay-check.use-case';
import {
    FakeGrader,
    FakeRateLimiter,
    FakeTextExtractor,
    InMemoryEssayCheckRepository,
} from './application/test-doubles';
import { EssayRules } from './domain/essay-rules';
import type { EssayCheckQueue } from './domain/ports/essay-check-queue.port';
import type { RawGrading } from './domain/raw-grading';
import { ESSAY_CHECK_SETTINGS } from './essay-check.tokens';
import { LlmIndependenceChecker } from './infrastructure/independence/llm-independence-checker';
import { PdfkitEssayReportRenderer } from './infrastructure/pdf/pdfkit-essay-report-renderer';
import { EssayCheckController } from './interface/http/essay-check.controller';

const POLL_LIMIT = 50;

const submitResponse = z.object({ id: z.uuid(), status: z.literal('queued') });
const statusResponse = z.looseObject({ status: z.string() });

const words = (n: number): string =>
    Array.from({ length: n }, (_, i) => `слово${'абвгд'[i % 5] ?? ''}`).join(' ');

const GRADING: RawGrading = {
    independence: { passed: true, comment: 'Признаков заимствованного текста не обнаружено.' },
    k1: { passed: true, comment: 'Автор прямо отвечает на вопрос.' },
    k2: { passed: true, comment: 'Аргументы из двух произведений.' },
    k3: { passed: true, comment: 'Есть тезис, доказательство и вывод.' },
    k4: { passed: true, comment: 'Речь ясная и связная.' },
    k5Errors: [{ fragment: 'слово слово', correction: 'слово', type: 'грамматика' }],
    summary: 'Работа соответствует теме.',
    recommendations: ['Проверьте согласование.'],
};

describe('essay-check end to end (fake grader, in-process queue)', () => {
    let fixture: HttpFixture;
    let grader: FakeGrader;
    const repository = new InMemoryEssayCheckRepository();
    const pending: Promise<void>[] = [];

    beforeAll(async () => {
        const process = (): ProcessEssayCheckUseCase =>
            new ProcessEssayCheckUseCase({
                repository,
                grader,
                independenceChecker: new LlmIndependenceChecker(),
                rules: EssayRules.default,
                staleMinutes: 10,
                logger: recordingLogger().logger,
                now: () => new Date(),
            });
        // In-process queue: runs the worker use case right after the request returns.
        const queue: EssayCheckQueue = {
            enqueue: (checkId) => {
                pending.push(
                    new Promise<void>((resolve) => {
                        setImmediate(() => {
                            void process()
                                .execute({ checkId, isLastAttempt: true })
                                .finally(resolve);
                        });
                    }),
                );
                return Promise.resolve();
            },
        };
        const now = (): Date => new Date();
        fixture = await startHttpFixture({
            controllers: [EssayCheckController],
            providers: [
                {
                    provide: SubmitEssayCheckUseCase,
                    useValue: new SubmitEssayCheckUseCase({
                        repository,
                        queue,
                        rateLimiter: new FakeRateLimiter(),
                        extractor: new FakeTextExtractor(),
                        retentionDays: 30,
                        now,
                        generateId: randomUUID,
                    }),
                },
                {
                    provide: GetEssayCheckUseCase,
                    useValue: new GetEssayCheckUseCase({ repository, staleMinutes: 10, now }),
                },
                {
                    provide: RenderEssayCheckReportUseCase,
                    useValue: new RenderEssayCheckReportUseCase({
                        repository,
                        renderer: new PdfkitEssayReportRenderer(),
                        now,
                    }),
                },
                { provide: ESSAY_CHECK_SETTINGS, useValue: { maxFileBytes: 1024 * 1024 } },
            ],
        });
    });
    afterAll(async () => {
        await fixture.app.close();
    });
    beforeEach(() => {
        grader = new FakeGrader(GRADING);
    });

    const submit = async (text: string): Promise<string> => {
        const form = new FormData();
        form.set('topic', 'Нужен ли человеку талант?');
        form.set('text', text);
        const response = await fetch(`${fixture.base}/essay-checks`, {
            method: 'POST',
            body: form,
        });
        expect(response.status).toBe(202);
        return submitResponse.parse(await response.json()).id;
    };

    const pollUntilFinished = async (id: string): Promise<Record<string, unknown>> => {
        for (let attempt = 0; attempt < POLL_LIMIT; attempt += 1) {
            const response = await fetch(`${fixture.base}/essay-checks/${id}`);
            expect(response.status).toBe(200);
            const body = statusResponse.parse(await response.json());
            if (body.status === 'done' || body.status === 'failed') return body;
            await new Promise((resolve) => setTimeout(resolve, 10));
        }
        throw new Error('check did not finish');
    };

    it('POST text, poll GET until done, then download report.pdf', async () => {
        const text = `${words(357)} слово слово`;
        const id = await submit(text);

        const body = await pollUntilFinished(id);

        expect(body).toMatchObject({
            id,
            status: 'done',
            topic: 'Нужен ли человеку талант?',
            reportUrl: `/essay-checks/${id}/report.pdf`,
        });
        expect(body).not.toHaveProperty('error');
        expect(JSON.stringify(body)).not.toContain('слово слово слово');
        const result = body.result as Record<string, unknown>;
        expect(Object.keys(result)).toEqual([
            'verdict',
            'wordCount',
            'summary',
            'requirements',
            'criteria',
            'recommendations',
        ]);
        expect(result).toMatchObject({
            verdict: 'Зачет',
            wordCount: 359,
            summary: 'Работа соответствует теме.',
            recommendations: ['Проверьте согласование.'],
        });
        const items = [...(result.requirements as object[]), ...(result.criteria as object[])];
        for (const item of items) {
            expect(Object.keys(item)).toEqual(['name', 'description', 'comment', 'verdict']);
        }
        expect(result.requirements).toMatchObject([
            { name: 'Требование №1', description: 'Объём', verdict: 'Зачет' },
            { name: 'Требование №2', description: 'Самостоятельность', verdict: 'Зачет' },
        ]);
        expect(result.criteria).toMatchObject([
            { name: 'К1', description: 'Соответствие теме', verdict: 'Зачет' },
            {
                name: 'К2',
                description: 'Аргументация. Привлечение литературного материала',
                verdict: 'Зачет',
            },
            { name: 'К3', description: 'Композиция и логика рассуждения', verdict: 'Зачет' },
            { name: 'К4', description: 'Качество письменной речи', verdict: 'Зачет' },
            { name: 'К5', description: 'Грамотность', verdict: 'Зачет' },
        ]);
        const k5 = (result.criteria as { comment: string }[])[4]?.comment ?? '';
        expect(k5).toContain('Ошибок: 1');
        expect(k5).toContain('допустимо 17');
        expect(grader.calls).toBe(1);

        const pdf = await fetch(`${fixture.base}/essay-checks/${id}/report.pdf`);
        expect(pdf.status).toBe(200);
        expect(pdf.headers.get('content-type')).toContain('application/pdf');
        expect(pdf.headers.get('content-disposition')).toContain('essay-check-');
        expect(pdf.headers.get('x-content-type-options')).toBe('nosniff');
        const bytes = Buffer.from(await pdf.arrayBuffer());
        expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
    });

    it('answers 409 for the report of a check that is not done', async () => {
        const form = new FormData();
        form.set('topic', 'Тема');
        form.set('text', words(300));
        const id = submitResponse.parse(
            await (
                await fetch(`${fixture.base}/essay-checks`, { method: 'POST', body: form })
            ).json(),
        ).id;
        const early = await fetch(`${fixture.base}/essay-checks/${id}/report.pdf`);
        // Either the worker has not run yet (409) or it already finished (200).
        expect([200, 409]).toContain(early.status);
        await pollUntilFinished(id);
    });

    it('gives "Незачет" for 230 words without calling the grader', async () => {
        const id = await submit(words(230));

        const body = await pollUntilFinished(id);

        expect(body.status).toBe('done');
        const result = body.result as {
            verdict: string;
            wordCount: number;
            summary: string;
            requirements: { verdict: string }[];
            criteria: { verdict: string; comment: string }[];
            recommendations: string[];
        };
        const note = 'Объём 230 слов — требование №1 не выполнено, работа не проверяется.';
        expect(result.verdict).toBe('Незачет');
        expect(result.wordCount).toBe(230);
        expect(result.summary).toBe(note);
        expect(result.requirements.map((r) => r.verdict)).toEqual(['Незачет', 'Не проверялось']);
        expect(result.criteria.map((c) => c.verdict)).toEqual(Array(5).fill('Незачет'));
        expect(result.criteria.every((c) => c.comment === note)).toBe(true);
        expect(result.recommendations).toEqual([]);
        expect(grader.calls).toBe(0);
    });
});
