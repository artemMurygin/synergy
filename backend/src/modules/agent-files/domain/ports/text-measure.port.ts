/** Измерение ширины текста для подгонки под область: метрики шрифта темы. */
export abstract class TextMeasurePort {
    /** Ширина одной строки текста в дюймах при размере шрифта `fontSizePt` (жирный — `bold`). */
    abstract width(text: string, fontSizePt: number, bold?: boolean): number;
}
