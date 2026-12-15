import { describe, expect, it } from 'vitest';
import { ArgumentInvalidError } from '../../../../../shared/errors';
import {
    PresentationTheme,
    type PresentationThemeInput,
} from '../../../domain/presentation/presentation-theme';

const valid: PresentationThemeInput = {
    fontFace: 'Arial',
    text: '1F2937',
    background: 'FFFFFF',
    accent: '2563EB',
    palette: ['2563EB', '16A34A', 'F59E0B'],
    fontSizes: {
        heading: { minPt: 24, maxPt: 36 },
        body: { minPt: 12, maxPt: 20 },
        table: { minPt: 9, maxPt: 14 },
        metricValue: { minPt: 28, maxPt: 54 },
        caption: { minPt: 9, maxPt: 12 },
    },
};

describe('PresentationTheme.of', () => {
    it('принимает корректную тему', () => {
        const t = PresentationTheme.of(valid);
        expect(t.fontFace).toBe('Arial');
        expect(t.fontSizes.body.maxPt).toBe(20);
    });
    it.each([
        ['пустой шрифт', { ...valid, fontFace: ' ' }],
        ['цвет с #', { ...valid, accent: '#2563EB' }],
        ['цвет не hex', { ...valid, text: 'XYZ123' }],
        ['короткий hex', { ...valid, background: 'FFF' }],
        ['палитра меньше трёх', { ...valid, palette: ['2563EB', '16A34A'] }],
        ['цвет палитры неверен', { ...valid, palette: ['2563EB', '16A34A', 'zz'] }],
        [
            'minPt больше maxPt',
            { ...valid, fontSizes: { ...valid.fontSizes, body: { minPt: 20, maxPt: 12 } } },
        ],
        [
            'minPt не положителен',
            { ...valid, fontSizes: { ...valid.fontSizes, caption: { minPt: 0, maxPt: 12 } } },
        ],
    ])('%s: ошибка конфигурации', (_n, raw) => {
        expect(() => PresentationTheme.of(raw)).toThrow(ArgumentInvalidError);
    });
    it('сообщение называет поле', () => {
        expect(() => PresentationTheme.of({ ...valid, accent: 'nope' })).toThrow(/accent/);
    });
    it('minPt равен maxPt допустим', () => {
        expect(() =>
            PresentationTheme.of({
                ...valid,
                fontSizes: { ...valid.fontSizes, body: { minPt: 14, maxPt: 14 } },
            }),
        ).not.toThrow();
    });
});
