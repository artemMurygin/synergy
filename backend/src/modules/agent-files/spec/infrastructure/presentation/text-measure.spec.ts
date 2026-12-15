import { describe, expect, it } from 'vitest';
import { TextMeasure } from '../../../infrastructure/presentation/text-measure';

describe('TextMeasure', () => {
    const measure = new TextMeasure();

    it('широкие буквы шире узких', () => {
        expect(measure.width('ММММ', 12)).toBeGreaterThan(measure.width('iiii', 12));
    });

    it('ширина линейна по размеру шрифта', () => {
        const small = measure.width('Пример текста', 10);
        const large = measure.width('Пример текста', 20);
        expect(large / small).toBeCloseTo(2, 2);
    });

    it('кириллица измеряется', () => {
        expect(measure.width('Привет', 12)).toBeGreaterThan(0);
        expect(measure.width('Привет, мир', 12)).toBeGreaterThan(measure.width('Привет', 12));
    });

    it('ширина в дюймах: 12 pt «M» порядка 0,1 дюйма', () => {
        const width = measure.width('M', 12);
        expect(width).toBeGreaterThan(0.08);
        expect(width).toBeLessThan(0.18);
    });

    it('жирный шрифт не уже обычного', () => {
        expect(measure.width('Заголовок', 12, true)).toBeGreaterThanOrEqual(
            measure.width('Заголовок', 12, false),
        );
    });

    it('шрифт регистрируется один раз на процесс', () => {
        new TextMeasure();
        new TextMeasure();
        expect(measure.width('a', 12)).toBeGreaterThan(0);
    });
});
