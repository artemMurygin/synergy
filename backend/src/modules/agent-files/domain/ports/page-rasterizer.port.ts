export interface RenderedPage {
    /** Номер страницы с 1. */
    page: number;
    png: Buffer;
    text: string;
    /** Страница почти однотонная (пустая). */
    blank: boolean;
}

/** Растеризация страниц PDF. */
export abstract class PageRasterizerPort {
    abstract render(input: {
        pdf: Buffer;
        pages: number[];
        maxSidePx: number;
    }): Promise<RenderedPage[]>;
    abstract pageCount(pdf: Buffer): Promise<number>;
}
