import { extractText, getDocumentProxy } from 'unpdf';
import { describe, expect, it } from 'vitest';
import { EssayCheck } from '../../domain/essay-check';
import { EssayCheckResult, type EvaluationItem } from '../../domain/essay-check-result';
import { EssayText } from '../../domain/essay-text';
import { EssayTopic } from '../../domain/essay-topic';
import { PdfkitEssayReportRenderer } from './pdfkit-essay-report-renderer';

const LONG =
    'Подробный комментарий к оценке, который достаточно длинный для переноса строк. '.repeat(8);

function item(
    name: string,
    description: string,
    verdict: EvaluationItem['verdict'],
): EvaluationItem {
    return { name, description, comment: LONG, verdict };
}

function buildCheck(essayText: string): EssayCheck {
    const now = new Date('2026-11-24T10:00:00Z');
    const check = EssayCheck.create({
        id: '11111111-1111-4111-8111-111111111111',
        topic: EssayTopic.create('Что значит быть человеком?'),
        essay: EssayText.create(essayText),
        source: 'text',
        now,
        retentionDays: 30,
    });
    check.start(now);
    check.complete(
        EssayCheckResult.create({
            verdict: 'Зачет',
            wordCount: 400,
            summary: 'Работа выполнена хорошо и соответствует теме.',
            requirements: [
                item('Требование №1', 'Объём', 'Зачет'),
                item('Требование №2', 'Самостоятельность', 'Зачет'),
            ],
            criteria: [
                item('К1', 'Соответствие теме', 'Зачет'),
                item('К2', 'Аргументация. Привлечение литературного материала', 'Зачет'),
                item('К3', 'Композиция и логика рассуждения', 'Незачет'),
                item('К4', 'Качество письменной речи', 'Зачет'),
                item('К5', 'Грамотность', 'Зачет'),
            ],
            recommendations: ['Улучшите композицию.', 'Добавьте примеры.'],
        }),
        now,
    );
    return check;
}

async function pdfText(buffer: Buffer): Promise<{ text: string; pages: number }> {
    const pdf = await getDocumentProxy(new Uint8Array(buffer));
    const { text, totalPages } = await extractText(pdf, { mergePages: true });
    return { text, pages: totalPages };
}

describe('PdfkitEssayReportRenderer', () => {
    const renderer = new PdfkitEssayReportRenderer();

    it('renders a PDF with cyrillic text, verdicts, criteria and disclaimer', async () => {
        const buffer = await renderer.render({
            check: buildCheck('Сочинение про человека и его выбор.'),
            generatedAt: new Date('2026-11-24T10:05:00Z'),
        });
        expect(buffer.subarray(0, 5).toString()).toBe('%PDF-');
        const { text } = await pdfText(buffer);
        const flat = text.replace(/\s+/g, ' ');
        expect(flat).toContain('Результат проверки итогового сочинения');
        expect(flat).toContain('Что значит быть человеком?');
        expect(flat).toContain('Зачет');
        for (const k of ['К1', 'К2', 'К3', 'К4', 'К5']) expect(flat).toContain(k);
        expect(flat).toContain('Требование №1');
        expect(flat).toContain('Требование №2');
        expect(flat).toContain('Улучшите композицию.');
        expect(flat).toContain('Сочинение про человека и его выбор.');
        expect(flat).toContain('Предварительная оценка ИИ. Не заменяет проверку экспертом');
    });

    it('breaks long content across pages', async () => {
        const essay = 'Очень длинное сочинение для проверки разрыва страниц. '.repeat(180);
        const buffer = await renderer.render({
            check: buildCheck(essay),
            generatedAt: new Date('2026-11-24T10:05:00Z'),
        });
        const { pages, text } = await pdfText(buffer);
        expect(pages).toBeGreaterThan(1);
        expect(text.replace(/\s+/g, ' ')).toContain('Предварительная оценка ИИ');
    });

    it('rejects a check without result', async () => {
        const check = EssayCheck.create({
            id: '22222222-2222-4222-8222-222222222222',
            topic: EssayTopic.create('Тема'),
            essay: EssayText.create('Текст'),
            source: 'text',
            now: new Date(),
            retentionDays: 1,
        });
        await expect(renderer.render({ check, generatedAt: new Date() })).rejects.toThrow();
    });
});
