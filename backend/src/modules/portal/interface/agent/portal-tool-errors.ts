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
import { InvalidSkillStatusError, SKILL_STATUSES, SkillStatus } from '../../domain/skill-status';

function nextStatuses(from: string): readonly string[] {
    const known = SKILL_STATUSES.find((status) => status === from);
    return known === undefined ? [] : SkillStatus.allowedNext(known);
}

function explainTransition(error: InvalidSkillTransitionError): string {
    const allowed = nextStatuses(error.from);
    const hint =
        allowed.length === 0
            ? 'из этого статуса переходов нет'
            : `допустимые следующие статусы: ${allowed.join(', ')}`;
    return `Нельзя перевести навык из статуса «${error.from}» в «${error.to}»: ${hint}`;
}

function explainRequestField(error: unknown): string | null {
    if (error instanceof InvalidRequestTitleError) {
        return `Недопустимое поле «название» (title): ${error.message}`;
    }
    if (error instanceof InvalidFrequencyError) {
        return `Недопустимое поле «частота» (frequency): ${error.message}`;
    }
    if (error instanceof InvalidPriorUsageError) {
        return `Недопустимое поле «пробовали ли решать задачу ИИ» (priorUsage): ${error.message}`;
    }
    if (error instanceof InvalidProcessTextError) {
        return `Недопустимое текстовое поле заявки (описание процесса или желаемый результат): ${error.message}`;
    }
    if (error instanceof InvalidDetailTextError) {
        return `Недопустимое текстовое поле заявки (источники данных или польза): ${error.message}`;
    }
    return null;
}

/** Turns a portal domain failure into Russian text for the model; null for unknown failures. */
export function explainPortalError(error: unknown): string | null {
    if (error instanceof AgentNameTakenError) return 'Нельзя: агент с таким названием уже есть';
    if (error instanceof ProductNameTakenError) return 'Нельзя: продукт с таким названием уже есть';
    if (error instanceof InvalidSkillTransitionError) return explainTransition(error);
    if (error instanceof AgentArchivedError) {
        return 'Агент в архиве: изменения недоступны, сначала нужно восстановить агента';
    }
    if (error instanceof SkillArchivedError) {
        return 'Навык в архиве: изменения недоступны, сначала нужно восстановить навык';
    }
    if (error instanceof AgentNotFoundError) return 'Агент не найден';
    if (error instanceof SkillNotFoundError) return 'Навык не найден';
    if (error instanceof ProductNotFoundError) return 'Продукт не найден';
    if (error instanceof DepartmentNotFoundError) return 'Отдел не найден';
    if (error instanceof RequestNotFoundError) return 'Такую заявку не нашёл';
    if (error instanceof InvalidSkillStatusError) {
        return `Неизвестный статус навыка; допустимые значения: ${SKILL_STATUSES.join(', ')}`;
    }
    if (error instanceof InvalidSkillNameError) {
        return `Недопустимое поле «название навыка» (name): ${error.message}`;
    }
    if (error instanceof InvalidSkillDescriptionError) {
        return `Недопустимое поле «описание навыка» (description): ${error.message}`;
    }
    const field = explainRequestField(error);
    if (field !== null) return field;
    if (error instanceof ArgumentInvalidError) return `Некорректное значение: ${error.message}`;
    return null;
}
