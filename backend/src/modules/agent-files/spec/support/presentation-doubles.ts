import { TextMeasurePort } from '../../domain/ports/text-measure.port';

/** Моноширинная метрика: каждый символ шириной 0,5 em; жирный — на 0,1 em шире. */
export class MonospaceTextMeasure extends TextMeasurePort {
    width(text: string, fontSizePt: number, bold = false): number {
        const em = bold ? 0.6 : 0.5;
        return (text.length * em * fontSizePt) / 72;
    }
}
