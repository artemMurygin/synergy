import { describe, expect, it } from 'vitest';
import { GetEditImpactUseCase } from '../../../application/use-cases/get-edit-impact.use-case';
import { CatalogEditForbiddenError } from '../../../domain/errors';
import { EDITOR, FakeAccess, InMemoryReferenceData } from './reference.fixtures';

function setup(): {
    access: FakeAccess;
    data: InMemoryReferenceData;
    useCase: GetEditImpactUseCase;
} {
    const access = new FakeAccess();
    const data = new InMemoryReferenceData();
    return { access, data, useCase: new GetEditImpactUseCase(access, data) };
}

describe('GetEditImpactUseCase', () => {
    it('без права отказывает', async () => {
        const { access, useCase } = setup();
        access.allowed = false;
        await expect(
            useCase.execute({ editor: EDITOR, entity: 'study_format', id: '1' }),
        ).rejects.toBeInstanceOf(CatalogEditForbiddenError);
    });

    it('возвращает число программ и курсов, использующих сущность', async () => {
        const { data, useCase } = setup();
        data.setUsage('study_format', '7', { programs: 230, courses: 15 });
        expect(await useCase.execute({ editor: EDITOR, entity: 'study_format', id: '7' })).toEqual({
            programs: 230,
            courses: 15,
        });
    });

    it('неиспользуемая сущность - нули', async () => {
        const { useCase } = setup();
        expect(await useCase.execute({ editor: EDITOR, entity: 'organisation', id: 'x' })).toEqual({
            programs: 0,
            courses: 0,
        });
    });
});
