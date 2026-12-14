import { describe, expect, it } from 'vitest';
import { InvalidRemoteSpecError } from '../../../domain/errors';
import { NormalizedSlideBox } from '../../../domain/google/normalized-slide-box';

describe('NormalizedSlideBox', () => {
    it('принимает координаты 0..1', () => {
        expect(NormalizedSlideBox.of({ x: 0.1, y: 0.2, width: 0.5, height: 0.3 })).toEqual({
            x: 0.1,
            y: 0.2,
            width: 0.5,
            height: 0.3,
        });
        expect(() => NormalizedSlideBox.of({ x: 0, y: 0, width: 1, height: 1 })).not.toThrow();
    });

    it('допускает x + width = 1 при погрешности float', () => {
        expect(() =>
            NormalizedSlideBox.of({ x: 0.7, y: 0.7, width: 0.3, height: 0.3 }),
        ).not.toThrow();
    });

    it('отклоняет выход за границы и вне 0..1', () => {
        const cases = [
            { x: -0.1, y: 0, width: 0.5, height: 0.5 },
            { x: 0, y: 1.1, width: 0.5, height: 0.5 },
            { x: 0.6, y: 0, width: 0.5, height: 0.5 },
            { x: 0, y: 0.6, width: 0.5, height: 0.5 },
        ];
        for (const c of cases)
            expect(() => NormalizedSlideBox.of(c)).toThrow(InvalidRemoteSpecError);
    });

    it('ширина и высота > 0, конечные числа', () => {
        expect(() => NormalizedSlideBox.of({ x: 0, y: 0, width: 0, height: 0.5 })).toThrow(
            InvalidRemoteSpecError,
        );
        expect(() => NormalizedSlideBox.of({ x: 0, y: 0, width: 0.5, height: -1 })).toThrow(
            InvalidRemoteSpecError,
        );
        expect(() =>
            NormalizedSlideBox.of({ x: Number.NaN, y: 0, width: 0.5, height: 0.5 }),
        ).toThrow(InvalidRemoteSpecError);
    });

    it('toEmu переводит в EMU с округлением', () => {
        const box = NormalizedSlideBox.of({ x: 0.1, y: 0.25, width: 0.5, height: 0.333 });
        expect(NormalizedSlideBox.toEmu(box, { width: 9144000, height: 5143500 })).toEqual({
            x: 914400,
            y: 1285875,
            width: 4572000,
            height: Math.round(0.333 * 5143500),
        });
    });
});
