import { describe, expect, it, vi } from 'vitest';
import { DocumentReviewUnavailableError } from '../../domain/errors';
import type { OfficeFileKind } from '../../domain/verification/office-file-kind';
import { OpenAiDocumentReview } from '../../infrastructure/openai-document-review';

const logger = {
    setContext: vi.fn(),
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
};
const png = (n: number): { page: number; jpeg: Buffer } => ({
    page: n,
    jpeg: Buffer.from(`JPG${String(n)}`),
});

const SCORES =
    '{"hierarchy":5,"readability":5,"spacing":5,"consistency":5,"expressiveness":5,"fitness":5}';
const answer = (defects: string, recs = '[]', scores = SCORES): string =>
    `{"defects":${defects},"design":{"scores":${scores},"recommendations":${recs}}}`;
const RUBRIC = 'КРИТЕРИИ-ТЕСТ: иерархия важнее украшений';

function review(invoke: ReturnType<typeof vi.fn>): OpenAiDocumentReview {
    return new OpenAiDocumentReview({ invoke } as never, logger as never);
}

describe('OpenAiDocumentReview.review', () => {
    it('в одном вызове передаёт критерии rubric и просит JSON с оценками', async () => {
        const invoke = vi.fn().mockResolvedValue({ content: answer('[]') });
        await review(invoke).review({ kind: 'document', images: [png(1)], rubric: RUBRIC });
        expect(invoke).toHaveBeenCalledTimes(1);
        const sent = JSON.stringify(invoke.mock.calls[0][0]);
        expect(sent).toContain('КРИТЕРИИ-ТЕСТ');
        for (const c of [
            'hierarchy',
            'readability',
            'spacing',
            'consistency',
            'expressiveness',
            'fitness',
        ])
            expect(sent).toContain(c);
        expect(sent).toContain('recommendations');
    });

    it('рекомендация без номера страницы — DocumentReviewUnavailableError', async () => {
        const invoke = vi
            .fn()
            .mockResolvedValue({ content: answer('[]', '[{"description":"без страницы"}]') });
        await expect(
            review(invoke).review({ kind: 'document', images: [png(1)], rubric: RUBRIC }),
        ).rejects.toBeInstanceOf(DocumentReviewUnavailableError);
    });

    it('помечает JPEG-изображения MIME image/jpeg', async () => {
        const invoke = vi.fn().mockResolvedValue({ content: answer('[]') });
        await review(invoke).review({ kind: 'document', images: [png(1)], rubric: RUBRIC });
        const sent = JSON.stringify(invoke.mock.calls[0][0]);
        expect(sent).toContain('data:image/jpeg;base64,');
        expect(sent).not.toContain('data:image/png');
    });

    it('подписывает вид файла: таблица, документ, презентация', async () => {
        const labels: [OfficeFileKind, string][] = [
            ['spreadsheet', 'Страницы таблицы'],
            ['document', 'Страницы документа'],
            ['presentation', 'Страницы презентации'],
        ];
        for (const [kind, label] of labels) {
            const invoke = vi.fn().mockResolvedValue({ content: answer('[]') });
            await review(invoke).review({ kind, images: [png(1)], rubric: RUBRIC });
            expect(JSON.stringify(invoke.mock.calls[0][0])).toContain(label);
        }
    });

    it('контрольный список включает обрезанные столбцы и ячейки ###', async () => {
        const invoke = vi.fn().mockResolvedValue({ content: answer('[]') });
        await review(invoke).review({ kind: 'spreadsheet', images: [png(1)], rubric: RUBRIC });
        const sent = JSON.stringify(invoke.mock.calls[0][0]);
        expect(sent).toContain('обрезанные столбцы');
        expect(sent).toContain('###');
    });

    it('sends images in batches of 6 with the checklist prompt', async () => {
        const invoke = vi.fn().mockResolvedValue({ content: answer('[]') });
        const images = Array.from({ length: 13 }, (_, i) => png(i + 1));

        const result = await review(invoke).review({
            kind: 'presentation',
            images,
            rubric: RUBRIC,
        });

        expect(invoke).toHaveBeenCalledTimes(3);
        const counts = invoke.mock.calls.map(
            ([messages]: unknown[]) =>
                ((messages as { content: unknown }[]).at(-1)?.content as { type: string }[]).filter(
                    (p) => p.type === 'image_url',
                ).length,
        );
        expect(counts).toEqual([6, 6, 1]);
        const all = JSON.stringify(invoke.mock.calls[0][0]);
        for (const word of [
            'обрезк',
            'наложени',
            'контраст',
            'перегруж',
            'выравнива',
            'таблиц',
            'диаграмм',
        ]) {
            expect(all).toContain(word);
        }
        expect(result.defects).toEqual([]);
        expect(result.design.overall).toBe(5);
    });

    it('parses issues with page numbers into DocumentIssue', async () => {
        const invoke = vi.fn().mockResolvedValue({
            content:
                '```json\n' +
                answer('[{"page":2,"kind":"cropped","description":"Текст обрезан"}]') +
                '\n```',
        });

        const result = await review(invoke).review({
            kind: 'document',
            images: [png(1), png(2)],
            rubric: RUBRIC,
        });

        expect(result.defects).toHaveLength(1);
        expect(result.defects[0]).toMatchObject({
            source: 'visual',
            kind: 'cropped',
            page: 2,
            description: 'Текст обрезан',
        });
    });

    it('merges batches: defects are summed, scores take the minimum', async () => {
        const invoke = vi
            .fn()
            .mockResolvedValueOnce({ content: answer('[]') })
            .mockResolvedValueOnce({
                content: answer(
                    '[{"page":7,"kind":"overlap","description":"x"}]',
                    '[{"page":7,"description":"слабый ритм"}]',
                    SCORES.replace('"spacing":5', '"spacing":2'),
                ),
            });
        const images = Array.from({ length: 7 }, (_, i) => png(i + 1));

        const result = await review(invoke).review({
            kind: 'presentation',
            images,
            rubric: RUBRIC,
        });

        expect(result.defects.map((i) => i.page)).toEqual([7]);
        expect(result.design.scores.spacing).toBe(2);
        expect(result.design.overall).toBe(2);
        expect(result.design.recommendations.map((r) => r.page)).toEqual([7]);
    });

    it('throws DocumentReviewUnavailableError on an invalid answer', async () => {
        const invoke = vi.fn().mockResolvedValue({ content: 'всё хорошо' });

        await expect(
            review(invoke).review({ kind: 'document', images: [png(1)], rubric: RUBRIC }),
        ).rejects.toBeInstanceOf(DocumentReviewUnavailableError);
    });

    it('throws DocumentReviewUnavailableError on a schema violation', async () => {
        const invoke = vi
            .fn()
            .mockResolvedValue({
                content: answer('[]', '[]', SCORES.replace('"fitness":5', '"fitness":6')),
            });

        await expect(
            review(invoke).review({ kind: 'document', images: [png(1)], rubric: RUBRIC }),
        ).rejects.toBeInstanceOf(DocumentReviewUnavailableError);
    });

    it('throws DocumentReviewUnavailableError when the model fails, without images in the message', async () => {
        const invoke = vi.fn().mockRejectedValue(new Error('timeout'));

        const error = await review(invoke)
            .review({ kind: 'document', images: [png(1)], rubric: RUBRIC })
            .catch((e: unknown) => e);

        expect(error).toBeInstanceOf(DocumentReviewUnavailableError);
        expect((error as Error).message).not.toContain(Buffer.from('PNG1').toString('base64'));
    });

    it('does not put images into logs', async () => {
        const invoke = vi.fn().mockResolvedValue({ content: answer('[]') });

        await review(invoke).review({ kind: 'document', images: [png(1)], rubric: RUBRIC });

        const logged = JSON.stringify(Object.values(logger).flatMap((fn) => fn.mock.calls));
        expect(logged).not.toContain(Buffer.from('PNG1').toString('base64'));
        expect(logged).not.toContain('data:image');
    });
});
