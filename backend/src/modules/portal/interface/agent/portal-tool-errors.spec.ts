import { describe, expect, it } from 'vitest';
import { ArgumentInvalidError } from '../../../../shared/errors';
import { InvalidDetailTextError } from '../../domain/detail-text';
import {
    AgentArchivedError,
    AgentNameTakenError,
    AgentNotFoundError,
    DepartmentNotFoundError,
    InvalidPriorUsageError,
    InvalidSkillTransitionError,
    ProductNameTakenError,
    ProductNotFoundError,
    RequestNotFoundError,
    SkillArchivedError,
    SkillNotFoundError,
} from '../../domain/errors';
import { InvalidFrequencyError } from '../../domain/frequency';
import { InvalidProcessTextError } from '../../domain/process-text';
import { InvalidRequestTitleError } from '../../domain/request-title';
import { InvalidSkillDescriptionError } from '../../domain/skill-description';
import { InvalidSkillNameError } from '../../domain/skill-name';
import { explainPortalError } from './portal-tool-errors';

describe('explainPortalError', () => {
    it('занятые названия', () => {
        expect(explainPortalError(new AgentNameTakenError())).toContain(
            'агент с таким названием уже есть',
        );
        expect(explainPortalError(new ProductNameTakenError())).toContain(
            'продукт с таким названием уже есть',
        );
    });

    it('недопустимый переход перечисляет допустимые следующие статусы', () => {
        const text = explainPortalError(new InvalidSkillTransitionError('planned', 'launched'));
        expect(text).toContain('planned');
        expect(text).toContain('launched');
        expect(text).toContain('in_dev');
    });

    it('переход из неизвестного статуса не падает', () => {
        expect(explainPortalError(new InvalidSkillTransitionError('weird', 'launched'))).toEqual(
            expect.any(String),
        );
    });

    it('архивные агент и навык', () => {
        expect(explainPortalError(new AgentArchivedError('a'))).toContain('архив');
        expect(explainPortalError(new SkillArchivedError('s'))).toContain('архив');
    });

    it('не найдено', () => {
        expect(explainPortalError(new AgentNotFoundError('a'))).toContain('Агент не найден');
        expect(explainPortalError(new SkillNotFoundError('s'))).toContain('Навык не найден');
        expect(explainPortalError(new ProductNotFoundError('p'))).toContain('Продукт не найден');
        expect(explainPortalError(new DepartmentNotFoundError('d'))).toContain('Отдел не найден');
        expect(explainPortalError(new RequestNotFoundError('r'))).toContain('не нашёл');
    });

    it('валидация заявки называет поле', () => {
        expect(explainPortalError(new InvalidRequestTitleError('x'))).toContain('название');
        expect(explainPortalError(new InvalidFrequencyError('x'))).toContain('частота');
        expect(explainPortalError(new InvalidPriorUsageError('x'))).toContain('priorUsage');
        expect(explainPortalError(new InvalidProcessTextError('too long'))).toContain('too long');
        expect(explainPortalError(new InvalidDetailTextError('too long'))).toContain('too long');
    });

    it('валидация навыка называет поле по-русски', () => {
        expect(explainPortalError(new InvalidSkillDescriptionError('too long'))).toContain(
            'описание навыка',
        );
        expect(explainPortalError(new InvalidSkillNameError('empty'))).toContain('название навыка');
    });

    it('ArgumentInvalidError отдаёт сообщение', () => {
        expect(
            explainPortalError(new ArgumentInvalidError('Catalog name must not be empty')),
        ).toContain('Catalog name must not be empty');
    });

    it('неизвестная ошибка -> null', () => {
        expect(explainPortalError(new Error('boom'))).toBeNull();
        expect(explainPortalError('строка')).toBeNull();
    });
});
