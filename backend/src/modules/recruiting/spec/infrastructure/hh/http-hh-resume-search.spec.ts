import { describe, expect, it, vi, type Mock } from 'vitest';
import { SearchParams } from '../../../domain/search-params';
import { HttpHhResumeSearch } from '../../../infrastructure/hh/http-hh-resume-search';
import item from '../../support/search-item.fixture.json';

function create(response: unknown = { found: 0, pages: 0, items: [] }): {
    search: HttpHhResumeSearch;
    get: Mock;
} {
    const get = vi.fn().mockResolvedValue(response);
    return { search: new HttpHhResumeSearch({ get }), get };
}

describe('HttpHhResumeSearch.searchPage', () => {
    it('вызывает GET /resumes с параметрами, page и per_page; массивы повтором ключа', async () => {
        const { search, get } = create({ found: 250, pages: 3, items: [item] });
        const params = SearchParams.create({
            text: 'менеджер ВЭД',
            area: [1, 2],
            relocation: true,
        });

        const page = await search.searchPage(params, 2, 100);

        expect(get).toHaveBeenCalledTimes(1);
        const [path, query] = get.mock.calls[0] as [string, URLSearchParams];
        expect(path).toBe('/resumes');
        expect(query.get('text')).toBe('менеджер ВЭД');
        expect(query.getAll('area')).toEqual(['1', '2']);
        expect(query.get('relocation')).toBe('true');
        expect(query.get('page')).toBe('2');
        expect(query.get('per_page')).toBe('100');
        expect(page.found).toBe(250);
        expect(page.pages).toBe(3);
        expect(page.items).toHaveLength(1);
        expect(page.items[0]?.id).toBe((item as { id: string }).id);
    });

    it('page × perPage >= 2000 -> пустая страница без запроса', async () => {
        const { search, get } = create();
        const page = await search.searchPage(SearchParams.create({ text: 'a' }), 20, 100);
        expect(get).not.toHaveBeenCalled();
        expect(page.items).toEqual([]);
    });

    it('последняя допустимая страница (19) запрашивается', async () => {
        const { search, get } = create();
        await search.searchPage(SearchParams.create({ text: 'a' }), 19, 100);
        expect(get).toHaveBeenCalledTimes(1);
    });

    it('битый элемент выдачи пропускается, остальные возвращаются', async () => {
        const { search } = create({
            found: 2,
            pages: 1,
            items: [{ id: 'broken' }, item],
        });
        const page = await search.searchPage(SearchParams.create({ text: 'x' }), 0, 100);
        expect(page.items.map((entry) => entry.id)).toEqual([(item as { id: string }).id]);
    });
});
