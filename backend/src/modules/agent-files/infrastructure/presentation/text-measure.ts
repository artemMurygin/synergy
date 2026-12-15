import { join } from 'node:path';
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { TextMeasurePort } from '../../domain/ports/text-measure.port';

const FONTS_DIR = join(__dirname, '..', '..', 'assets', 'fonts');
const REGULAR_FAMILY = 'AgentFilesLiberationSans';
const BOLD_FAMILY = 'AgentFilesLiberationSansBold';
const POINTS_PER_INCH = 72;
const MEASURE_SIZE_PX = 100;

let fontsRegistered = false;

function registerFonts(): void {
    if (fontsRegistered) return;
    GlobalFonts.registerFromPath(join(FONTS_DIR, 'LiberationSans-Regular.ttf'), REGULAR_FAMILY);
    GlobalFonts.registerFromPath(join(FONTS_DIR, 'LiberationSans-Bold.ttf'), BOLD_FAMILY);
    fontsRegistered = true;
}

/** Метрики Liberation Sans (совместим по ширинам с Arial из темы); ширина в дюймах. */
export class TextMeasure extends TextMeasurePort {
    private readonly context = createCanvas(1, 1).getContext('2d');

    constructor() {
        super();
        registerFonts();
    }

    width(text: string, fontSizePt: number, bold = false): number {
        this.context.font = `${String(MEASURE_SIZE_PX)}px ${bold ? BOLD_FAMILY : REGULAR_FAMILY}`;
        const widthAtMeasureSize = this.context.measureText(text).width;
        return (widthAtMeasureSize / MEASURE_SIZE_PX) * (fontSizePt / POINTS_PER_INCH);
    }
}
