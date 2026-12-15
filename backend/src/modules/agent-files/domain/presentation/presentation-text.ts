import { InvalidDocumentSpecError } from '../errors';

/** Фигура слайда с текстом; `id` — из `p:cNvPr`, по нему правится текст. */
export interface ReadShape {
    readonly id: number;
    readonly kind: 'title' | 'subtitle' | 'text' | 'smartart';
    readonly paragraphs: readonly string[];
    /** Поля и SmartArt править нельзя. */
    readonly editable: boolean;
}

/** Таблица слайда: `rows[row][column]` — текст ячеек, номера с 1 при правке. */
export interface ReadTable {
    readonly id: number;
    readonly rows: readonly (readonly string[])[];
    readonly editable: boolean;
}

export interface ReadSlide {
    readonly number: number;
    readonly shapes: readonly ReadShape[];
    readonly tables: readonly ReadTable[];
    readonly notes: readonly string[];
    readonly skippedImages: number;
    /** Слайд один больше лимита ответа: часть содержимого отброшена. */
    readonly truncated?: boolean;
}

/** Текст презентации для чтения агентом: слайды с идентификаторами фигур, лимит объёма и продолжение. */
export interface PresentationText {
    readonly totalSlides: number;
    readonly slides: readonly ReadSlide[];
    /** Сколько изображений пропущено во всей презентации. */
    readonly skippedImages: number;
    /** Номер слайда, с которого продолжить чтение, если ответ усечён лимитом. */
    readonly nextSlide?: number;
}

const tableChars = (table: ReadTable): number =>
    table.rows.reduce((sum, row) => sum + row.reduce((s, cell) => s + cell.length, 0), 0);
const shapeChars = (shape: ReadShape): number =>
    shape.paragraphs.reduce((sum, p) => sum + p.length, 0);
const slideChars = (slide: ReadSlide): number =>
    slide.shapes.reduce((sum, s) => sum + shapeChars(s), 0) +
    slide.tables.reduce((sum, t) => sum + tableChars(t), 0) +
    slide.notes.reduce((sum, n) => sum + n.length, 0);

export const PresentationText = {
    /**
     * Выбирает слайды с `fromSlide` в пределах `maxChars`: слайд целиком не режется, но первый
     * слайд ответа берётся всегда; если он один больше лимита, лишние фигуры и таблицы отбрасываются.
     */
    page(
        slides: readonly ReadSlide[],
        options: { fromSlide: number; maxChars: number },
    ): PresentationText {
        const { fromSlide, maxChars } = options;
        if (slides.length > 0 && (!Number.isInteger(fromSlide) || fromSlide < 1)) {
            throw new InvalidDocumentSpecError('Номер слайда должен быть целым числом от 1');
        }
        if (fromSlide > slides.length && slides.length > 0) {
            throw new InvalidDocumentSpecError(
                `В презентации ${String(slides.length)} слайдов, слайда ${String(fromSlide)} нет`,
            );
        }
        const result: ReadSlide[] = [];
        let used = 0;
        let next: number | undefined;
        for (const slide of slides.slice(Math.max(fromSlide, 1) - 1)) {
            const size = slideChars(slide);
            if (result.length === 0) {
                result.push(size > maxChars ? trim(slide, maxChars) : slide);
                used += Math.min(size, maxChars);
            } else if (used + size <= maxChars) {
                result.push(slide);
                used += size;
            } else {
                next = slide.number;
                break;
            }
        }
        return {
            totalSlides: slides.length,
            slides: result,
            skippedImages: slides.reduce((sum, s) => sum + s.skippedImages, 0),
            ...(next === undefined ? {} : { nextSlide: next }),
        };
    },
};

/** Оставляет начало слайда в пределах бюджета: фигуры, затем таблицы, затем заметки; хотя бы одну фигуру. */
function trim(slide: ReadSlide, budget: number): ReadSlide {
    let left = budget;
    const fits = (size: number, kept: number): boolean => {
        if (size <= left || kept === 0) {
            left -= size;
            return true;
        }
        return false;
    };
    const shapes: ReadShape[] = [];
    for (const shape of slide.shapes) {
        if (!fits(shapeChars(shape), shapes.length)) break;
        shapes.push(shape);
    }
    const tables: ReadTable[] = [];
    for (const table of slide.tables) {
        if (!fits(tableChars(table), shapes.length + tables.length)) break;
        tables.push(table);
    }
    const notes: string[] = [];
    for (const note of slide.notes) {
        if (note.length > Math.max(left, 0)) break;
        left -= note.length;
        notes.push(note);
    }
    return { ...slide, shapes, tables, notes, truncated: true };
}
