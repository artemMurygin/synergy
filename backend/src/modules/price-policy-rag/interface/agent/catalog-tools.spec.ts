import { describe, expect, it } from 'vitest';
import type { AgentRunContext } from '../../../../shared/agent-capability';
import type { GetCatalogDetailsUseCase } from '../../application/use-cases/get-catalog-details.use-case';
import type { SearchCatalogUseCase } from '../../application/use-cases/search-catalog.use-case';
import { CatalogFilterError } from '../../domain/search/catalog-filter';
import { createCatalogTools } from './catalog-tools';

const ctx = {} as AgentRunContext;
const tools = (search: Partial<SearchCatalogUseCase>): ReturnType<typeof createCatalogTools> =>
    createCatalogTools(
        {
            search: search as SearchCatalogUseCase,
            details: {} as GetCatalogDetailsUseCase,
            responseMaxChars: 10_000,
        },
        ctx,
    );

describe('createCatalogTools', () => {
    it('ошибка валидации возвращается текстом с допустимыми значениями', async () => {
        const out = await tools({}).search_catalog.invoke({ filters: { level: ['XXX'] } });
        expect(out).toContain('БАК');
    });

    it('доменная ошибка возвращается текстом, а не исключением', async () => {
        const out = await tools({
            execute: () => Promise.reject(new CatalogFilterError('нужен запрос или фильтр')),
        }).search_catalog.invoke({ limit: 3 });
        expect(out).toContain('нужен запрос или фильтр');
    });

    it('неизвестная ошибка пробрасывается', async () => {
        await expect(
            tools({ execute: () => Promise.reject(new Error('db down')) }).search_catalog.invoke({
                query: 'x',
            }),
        ).rejects.toThrow('db down');
    });
});
