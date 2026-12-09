import { type SearchParams } from '../search-params';
import { type SearchResumeItem } from '../search-resume-item';

export interface SearchPage {
    found: number;
    pages: number;
    items: SearchResumeItem[];
}

export abstract class HhResumeSearchPort {
    /**
     * Одна страница выдачи `GET /resumes`. За глубиной 2000 возвращает пустую страницу без запроса.
     * @throws HhAuthorizationLostError, HhDailyLimitError, HhInvalidParamsError, RecruitingNotConfiguredError
     */
    abstract searchPage(params: SearchParams, page: number, perPage: number): Promise<SearchPage>;
}
