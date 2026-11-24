import { describe, expect, it } from 'vitest';

import { parseCatalogId } from '../../domain/catalog-id';
import { PROGRAM_DETAILS_SECTIONS } from '../../domain/details/details-sections';
import {
    CatalogIdEntityMismatchError,
    DetailsAllMultipleIdsError,
    InvalidDetailsSectionError,
} from '../../domain/errors';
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

    describe("fields: 'all'", () => {
        it('возвращает только разделы с данными, без «нет данных»', async () => {
            const { useCase, query } = setup([
                program(1, {
                    overview: { title: 'A', notes: null },
                    careers: 'карьера',
                    exams: [],
                    about: '   ',
                    goals: 'цели',
                }),
            ]);
            const result = await useCase.execute({
                entity: 'program',
                ids: ['ПРГ-0001'],
                fields: 'all',
            });
            expect(result.records[0].sections).toEqual({
                overview: { title: 'A' },
                careers: 'карьера',
                goals: 'цели',
            });
            expect(query.loadSectionsCalls[0].groups).toContain('qualification');
        });

        it('с двумя id - DetailsAllMultipleIdsError', async () => {
            const { useCase } = setup([]);
            await expect(
                useCase.execute({
                    entity: 'program',
                    ids: ['ПРГ-0001', 'ПРГ-0002'],
                    fields: 'all',
                }),
            ).rejects.toBeInstanceOf(DetailsAllMultipleIdsError);
        });

        it('повторённый один id - одна запись, «все разделы» не отклоняются', async () => {
            const { useCase } = setup([program(1, { overview: { title: 'A' } })]);
            const result = await useCase.execute({
                entity: 'program',
                ids: ['ПРГ-0001', 'ПРГ-0001'],
                fields: 'all',
            });
            expect(result.records).toHaveLength(1);
        });

        it('not_found сохраняется', async () => {
            const { useCase } = setup([]);
            const result = await useCase.execute({
                entity: 'program',
                ids: ['ПРГ-0001'],
                fields: 'all',
            });
            expect(result.notFound).toEqual(['ПРГ-0001']);
        });
    });

    it('раздел по имени: пустые поля внутри чистятся, пустой раздел - «нет данных»', async () => {
        const { useCase } = setup([
            program(1, {
                overview: { title: 'A' },
                qualification: { name: 'Кв', notes: ' ', faculty: null },
                exams: [{ text: null }],
            }),
        ]);
        const result = await useCase.execute({
            entity: 'program',
            ids: ['ПРГ-0001'],
            fields: ['qualification', 'exams'],
        });
        expect(result.records[0].sections.qualification).toEqual({ name: 'Кв' });
        expect(result.records[0].sections.exams).toBe(NO_DATA);
    });
});
