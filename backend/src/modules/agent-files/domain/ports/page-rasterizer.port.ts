export interface RenderedPage {
    /** Номер страницы с 1. */
    page: number;
    png: Buffer;
    text: string;
    /** Страница почти однотонная (пустая). */
    blank: boolean;
}

/** Лёгкий анализ страницы без изображения: текст и пустота. */
export interface PageAnalysis {
    page: number;
    text: string;
    blank: boolean;
}

/** Растеризация страниц PDF. */
export abstract class PageRasterizerPort {
    /** Текст и признак пустоты всех страниц на малом масштабе; изображения не сохраняются. */
    abstract analyze(input: { pdf: Buffer; maxSidePx: number }): Promise<PageAnalysis[]>;
    abstract render(input: {
        pdf: Buffer;
        pages: number[];
        maxSidePx: number;
    }): Promise<RenderedPage[]>;
    abstract pageCount(pdf: Buffer): Promise<number>;
}
