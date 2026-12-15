import { describe, expect, it } from 'vitest';
import { PresentationText, type ReadSlide } from '../../../domain/presentation/presentation-text';

const slide = (number: number, text: string, extra: Partial<ReadSlide> = {}): ReadSlide => ({
    number,
    shapes: [{ id: 2, kind: 'text', paragraphs: [text], editable: true }],
    tables: [],
    notes: [],
    skippedImages: 0,
    ...extra,
});

describe('PresentationText.page', () => {
    it('возвращает все слайды, если они укладываются в лимит', () => {
        const result = PresentationText.page([slide(1, 'aaa'), slide(2, 'bbb')], {
            fromSlide: 1,
            maxChars: 100,
        });
        expect(result.slides.map((s) => s.number)).toEqual([1, 2]);
        expect(result.nextSlide).toBeUndefined();
        expect(result.totalSlides).toBe(2);
    });

    it('слайд целиком не режется: следующий, не влезший, уходит в nextSlide', () => {
        const result = PresentationText.page(
            [slide(1, 'a'.repeat(40)), slide(2, 'b'.repeat(40)), slide(3, 'c')],
            { fromSlide: 1, maxChars: 60 },
        );
        expect(result.slides.map((s) => s.number)).toEqual([1]);
        expect(result.nextSlide).toBe(2);
        expect(result.slides[0].truncated).toBeUndefined();
    });

    it('читает с указанного слайда', () => {
        const result = PresentationText.page([slide(1, 'a'), slide(2, 'b'), slide(3, 'c')], {
            fromSlide: 2,
            maxChars: 100,
        });
        expect(result.slides.map((s) => s.number)).toEqual([2, 3]);
    });

    it('слайд больше лимита отдаётся усечённым с пометкой, чтение продолжается дальше', () => {
        const big = slide(1, 'a'.repeat(50), {
            shapes: [
                { id: 2, kind: 'text', paragraphs: ['a'.repeat(50)], editable: true },
                { id: 3, kind: 'text', paragraphs: ['b'.repeat(50)], editable: true },
            ],
        });
        const result = PresentationText.page([big, slide(2, 'x')], { fromSlide: 1, maxChars: 60 });
        expect(result.slides).toHaveLength(1);
        expect(result.slides[0].truncated).toBe(true);
        expect(result.slides[0].shapes.map((s) => s.id)).toEqual([2]);
        expect(result.nextSlide).toBe(2);
    });

    it('суммирует пропущенные изображения по всей презентации', () => {
        const result = PresentationText.page(
            [slide(1, 'a', { skippedImages: 2 }), slide(2, 'b', { skippedImages: 1 })],
            { fromSlide: 1, maxChars: 100 },
        );
        expect(result.skippedImages).toBe(3);
    });

    it('слайда за пределами презентации нет — ошибка', () => {
        expect(() =>
            PresentationText.page([slide(1, 'a')], { fromSlide: 5, maxChars: 100 }),
        ).toThrow(/слайда 5 нет/);
    });
});
