import { ArgumentInvalidError } from '../../../../shared/errors';

export type FontSizeKind = 'heading' | 'body' | 'table' | 'metricValue' | 'caption';

export const FONT_SIZE_KINDS: readonly FontSizeKind[] = [
    'heading',
    'body',
    'table',
    'metricValue',
    'caption',
];

export interface FontSizeRange {
    readonly minPt: number;
    readonly maxPt: number;
}

export interface PresentationThemeInput {
    readonly fontFace: string;
    readonly text: string;
    readonly background: string;
    readonly accent: string;
    readonly palette: readonly string[];
    readonly fontSizes: Readonly<Record<FontSizeKind, FontSizeRange>>;
}

const HEX = /^[0-9A-Fa-f]{6}$/;
const MIN_PALETTE = 3;

function invalid(message: string): never {
    throw new ArgumentInvalidError(`Тема презентации: ${message}`);
}

function color(value: string, field: string): string {
    if (!HEX.test(value))
        invalid(`${field} должен быть hex из 6 цифр без «#», получено «${value}»`);
    return value.toUpperCase();
}

/** Тема оформления из настроек: шрифт, цвета (hex без `#`), палитра рядов, диапазоны размеров шрифта. */
export class PresentationTheme {
    private constructor(
        readonly fontFace: string,
        readonly text: string,
        readonly background: string,
        readonly accent: string,
        readonly palette: readonly string[],
        readonly fontSizes: Readonly<Record<FontSizeKind, FontSizeRange>>,
    ) {
        Object.freeze(this);
    }

    static of(input: PresentationThemeInput): PresentationTheme {
        const fontFace = input.fontFace.trim();
        if (fontFace.length === 0) invalid('fontFace пуст');
        if (input.palette.length < MIN_PALETTE)
            invalid(`palette должна содержать не меньше ${String(MIN_PALETTE)} цветов`);
        for (const kind of FONT_SIZE_KINDS) {
            const { minPt, maxPt } = input.fontSizes[kind];
            if (!Number.isFinite(minPt) || !Number.isFinite(maxPt) || minPt <= 0) {
                invalid(`fontSizes.${kind}: размеры должны быть положительными числами`);
            }
            if (minPt > maxPt)
                invalid(
                    `fontSizes.${kind}: minPt (${String(minPt)}) больше maxPt (${String(maxPt)})`,
                );
        }
        return new PresentationTheme(
            fontFace,
            color(input.text, 'text'),
            color(input.background, 'background'),
            color(input.accent, 'accent'),
            input.palette.map((c, i) => color(c, `palette[${String(i)}]`)),
            input.fontSizes,
        );
    }
}
