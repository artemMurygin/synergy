import { describe, expect, it } from 'vitest';
import { GetCatalogDictionariesUseCase } from '../../../application/use-cases/get-catalog-dictionaries.use-case';
import { CatalogEditForbiddenError } from '../../../domain/errors';
import { EDITOR, FakeAccess, InMemoryReferenceData } from './reference.fixtures';

function setup(): {
    access: FakeAccess;
    data: InMemoryReferenceData;
    useCase: GetCatalogDictionariesUseCase;
} {
    const access = new FakeAccess();
    const data = new InMemoryReferenceData();
    return { access, data, useCase: new GetCatalogDictionariesUseCase(access, data) };
}

describe('GetCatalogDictionariesUseCase', () => {
    it('без права отказывает и ничего не читает', async () => {
        const { access, useCase } = setup();
        access.allowed = false;
        await expect(useCase.execute({ editor: EDITOR })).rejects.toBeInstanceOf(
            CatalogEditForbiddenError,
        );
    });

    it('отдаёт справочники с usageCount и группами, организации и перечисления', async () => {
        const { data, useCase } = setup();
        data.addEntry('program_level', 'bak', 'Бакалавриат', 2);
        data.addEntry('program_level', 'mag', 'Магистратура', 1);
        const format = data.addEntry('study_format', 'online', 'Онлайн', 1, ['distance']);
        data.setUsage('study_format', String(format), { programs: 230, courses: 15 });
        const org = data.addOrganisation('Синергия');

        const result = await useCase.execute({ editor: EDITOR });

        expect(result.dictionaries.program_level.map((e) => e.code)).toEqual(['mag', 'bak']);
        expect(result.dictionaries.study_format[0]).toMatchObject({
            code: 'online',
            groups: ['distance'],
            usageCount: 245,
        });
        expect(result.dictionaries.admission_base).toEqual([]);
        expect(result.organisations).toEqual([{ id: org, name: 'Синергия' }]);
        expect(result.enums).toEqual({
            courseTariffs: ['default', 'basic', 'optima', 'premium'],
            programPricePeriods: ['first_year', 'next_years'],
            programPriceKinds: ['standard', 'job_guarantee'],
            coursePriceKinds: ['full', 'installment', 'lump_sum'],
            examKinds: ['required', 'choice', 'all', 'audition'],
            formatGroups: ['distance', 'offline', 'part_time', 'evening_weekend'],
        });
    });
});
