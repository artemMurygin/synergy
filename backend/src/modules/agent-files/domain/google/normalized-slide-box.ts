import { InvalidRemoteSpecError } from '../errors';

export interface NormalizedSlideBox {
    x: number;
    y: number;
    width: number;
    height: number;
}

export interface EmuBox {
    x: number;
    y: number;
    width: number;
    height: number;
}

const EPSILON = 1e-9;

/**
 * Прямоугольник на слайде в нормализованных координатах `0..1` (доля ширины/высоты страницы):
 * `x + width ≤ 1`, `y + height ≤ 1`, ширина и высота > 0. В EMU переводится по размеру страницы.
 */
export const NormalizedSlideBox = {
    of(input: { x: number; y: number; width: number; height: number }): NormalizedSlideBox {
        const { x, y, width, height } = input;
        for (const value of [x, y, width, height])
            if (!Number.isFinite(value))
                throw new InvalidRemoteSpecError('Координаты элемента слайда должны быть числами');
        if (x < 0 || y < 0 || x > 1 || y > 1)
            throw new InvalidRemoteSpecError('Координаты x и y элемента слайда — от 0 до 1');
        if (width <= 0 || height <= 0)
            throw new InvalidRemoteSpecError(
                'Ширина и высота элемента слайда должны быть больше 0',
            );
        if (x + width > 1 + EPSILON || y + height > 1 + EPSILON)
            throw new InvalidRemoteSpecError(
                'Элемент выходит за границы слайда (x + width и y + height ≤ 1)',
            );
        return { x, y, width, height };
    },

    toEmu(box: NormalizedSlideBox, page: { width: number; height: number }): EmuBox {
        return {
            x: Math.round(box.x * page.width),
            y: Math.round(box.y * page.height),
            width: Math.round(box.width * page.width),
            height: Math.round(box.height * page.height),
        };
    },
};
