import { z } from 'zod';
import { HhResumeSearchPort, type SearchPage } from '../../domain/ports/hh-resume-search.port';
import { type SearchParams } from '../../domain/search-params';
import { InvalidSearchItemError } from '../../domain/errors';
import { type SearchResumeItem } from '../../domain/search-resume-item';
import { parseSearchResumeItem } from './search-resume-item.schema';

export const HH_MAX_DEPTH = 2000;

interface ResumeGetter {
    get(path: string, query: URLSearchParams): Promise<unknown>;
}

const rawSearchPageSchema = z.object({
    found: z.number().default(0),
    pages: z.number().default(0),
    items: z.array(z.unknown()).default([]),
});

export class HttpHhResumeSearch extends HhResumeSearchPort {
    constructor(private readonly client: ResumeGetter) {
        super();
    }

    async searchPage(params: SearchParams, page: number, perPage: number): Promise<SearchPage> {
        if (page * perPage >= HH_MAX_DEPTH) {
            return { found: 0, pages: 0, items: [] };
        }
        const query = new URLSearchParams();
        for (const [key, value] of Object.entries(params.toRecord())) {
            if (Array.isArray(value)) {
                for (const entry of value) query.append(key, String(entry));
            } else {
                query.append(key, String(value));
            }
        }
        query.set('page', String(page));
        query.set('per_page', String(perPage));

        const raw = rawSearchPageSchema.parse(await this.client.get('/resumes', query));
        return {
            found: raw.found,
            pages: raw.pages,
            items: parseItems(raw.items),
        };
    }
}

/** Битый элемент выдачи пропускается: одно резюме не должно валить всю задачу. */
function parseItems(entries: unknown[]): SearchResumeItem[] {
    return entries.flatMap((entry) => {
        try {
            return [parseSearchResumeItem(entry)];
        } catch (error: unknown) {
            if (error instanceof InvalidSearchItemError) return [];
            throw error;
        }
    });
}
