export const SEARCH_DEPTH_LIMIT = 2000;
export const DEFAULT_PER_PAGE = 100;

/** Позиция в выдаче hh: следующая страница и размер страницы. */
export class SearchCursor {
    private constructor(
        readonly nextPage: number,
        readonly perPage: number,
        readonly drained: boolean,
    ) {}

    static start(): SearchCursor {
        return new SearchCursor(0, DEFAULT_PER_PAGE, false);
    }

    static restore(nextPage: number, perPage: number = DEFAULT_PER_PAGE): SearchCursor {
        return new SearchCursor(nextPage, perPage, false);
    }

    /** Курсор после обработанной страницы; пустая страница означает, что выдача кончилась. */
    advance(pageWasEmpty: boolean): SearchCursor {
        return new SearchCursor(this.nextPage + 1, this.perPage, this.drained || pageWasEmpty);
    }

    /** Выдача кончилась (пустая страница) или достигнута глубина 2000. */
    get isExhausted(): boolean {
        return this.drained || this.nextPage * this.perPage >= SEARCH_DEPTH_LIMIT;
    }
}
