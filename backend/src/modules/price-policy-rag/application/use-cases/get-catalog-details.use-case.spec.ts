import { describe, expect, it } from 'vitest';

import { parseCatalogId } from '../../domain/catalog-id';
import { PROGRAM_DETAILS_SECTIONS } from '../../domain/details/details-sections';
import { CatalogIdEntityMismatchError, InvalidDetailsSectionError } from '../../domain/errors';
import { CatalogIdFormatError } from '../../domain/catalog-id';
import { InMemoryCatalogDetailsQuery, type InMemoryDetailsRecord } from '../search-test-doubles';
import { GetCatalogDetailsUseCase, NO_DATA } from './get-catalog-details.use-case';

const program = (
    n: number,
    sections: InMemoryDetailsRecord['sections'],
): InMemoryDetailsRecord => ({
    entity: 'program',
    sourceId: `ПРГ-000${String(n)}`,
    id: `uuid-${String(n)}`,
    sections,
});

function setup(records: readonly InMemoryDetailsRecord[]): {
    query: InMemoryCatalogDetailsQuery;
    useCase: GetCatalogDetailsUseCase;
} {
    const query = new InMemoryCatalogDetailsQuery(records);
    return { query, useCase: new GetCatalogDetailsUseCase(query) };
}

describe('GetCatalogDetailsUseCase', () => {
    it('возвращает записи в порядке ids, overview всегда', async () => {
        const { useCase } = setup([
            program(1, { overview: { title: 'A' }, prices: [{ a: 1 }], careers: 'ночные' }),
            program(2, { overview: { title: 'B' }, prices: [{ a: 2 }], careers: 'дневные' }),
        ]);
        const result = await useCase.execute({
            entity: 'program',
            ids: ['ПРГ-0002', 'ПРГ-0001'],
            fields: ['prices', 'careers'],
        });
        expect(result.records.map((r) => r.id)).toEqual(['ПРГ-0002', 'ПРГ-0001']);
        expect(Object.keys(result.records[0].sections)).toEqual(['overview', 'prices', 'careers']);
        expect(result.records[0].sections.overview).toEqual({ title: 'B' });
        expect(result.records[1].sections.careers).toBe('ночные');
        expect(result.notFound).toEqual([]);
    });

    it('пустой раздел даёт «нет данных»', async () => {
        const { useCase } = setup([program(1, { overview: { title: 'A' } })]);
        const result = await useCase.execute({
            entity: 'program',
            ids: ['ПРГ-0001'],
            fields: ['exams'],
        });
        expect(result.records[0].sections.exams).toBe(NO_DATA);
    });

    it('неизвестный id попадает в notFound, остальные возвращаются', async () => {
        const { useCase } = setup([program(1, { overview: { title: 'A' } })]);
        const result = await useCase.execute({
            entity: 'program',
            ids: ['ПРГ-0009', 'ПРГ-0001'],
            fields: ['overview'],
        });
        expect(result.records.map((r) => r.id)).toEqual(['ПРГ-0001']);
        expect(result.notFound).toEqual(['ПРГ-0009']);
    });

    it('один запрос loadSections на все ids, группы по разделам', async () => {
        const { useCase, query } = setup([
            program(1, { overview: {} }),
            program(2, { overview: {} }),
        ]);
        await useCase.execute({
            entity: 'program',
            ids: ['ПРГ-0001', 'ПРГ-0002'],
            fields: ['prices', 'careers', 'about', 'exams'],
        });
        expect(query.loadSectionsCalls).toHaveLength(1);
        expect(query.loadSectionsCalls[0].ids).toEqual(['uuid-1', 'uuid-2']);
        expect([...query.loadSectionsCalls[0].groups].sort()).toEqual(
            ['exams', 'overview', 'prices', 'texts'].sort(),
        );
    });

    it('раздел чужой сущности - ошибка с перечнем разделов', async () => {
        const { useCase } = setup([]);
        const call = useCase.execute({ entity: 'program', ids: ['ПРГ-0001'], fields: ['faq'] });
        await expect(call).rejects.toBeInstanceOf(InvalidDetailsSectionError);
        await expect(call).rejects.toThrow(PROGRAM_DETAILS_SECTIONS.join(', '));
    });

    it('неверный формат id и id чужой сущности - ошибки', async () => {
        const { useCase } = setup([]);
        await expect(
            useCase.execute({ entity: 'program', ids: ['xx'], fields: ['overview'] }),
        ).rejects.toBeInstanceOf(CatalogIdFormatError);
        await expect(
            useCase.execute({ entity: 'program', ids: ['КРС-0001'], fields: ['overview'] }),
        ).rejects.toBeInstanceOf(CatalogIdEntityMismatchError);
        expect(parseCatalogId('КРС-0001').entity).toBe('course');
    });

    it('все id не найдены: нет вызова loadSections', async () => {
        const { useCase, query } = setup([]);
        const result = await useCase.execute({
            entity: 'program',
            ids: ['ПРГ-0001'],
            fields: ['overview'],
        });
        expect(result.records).toEqual([]);
        expect(result.notFound).toEqual(['ПРГ-0001']);
        expect(query.loadSectionsCalls).toHaveLength(0);
    });
});
