import type { ProductRef } from '../domain/ports/catalog-query.port';
import type { LinkedRequestView } from '../domain/ports/request-query.port';
import type { SkillView as SkillRow } from '../domain/ports/skill-query.port';
import { SkillStatus } from '../domain/skill-status';

/** Представление навыка для API: строка read-модели + допустимые переходы из текущего статуса. */
export type SkillView = SkillRow & { nextStatuses: SkillStatus[] };

/** Карточка навыка: представление + привязанные заявки (null, если роль их не видит). */
export type SkillDetailView = SkillView & { requests: LinkedRequestView[] | null };

/** Группа навыков одного агента для вида «по агентам». */
export interface SkillAgentGroupView {
    agent: { id: string; name: string };
    products: ProductRef[];
    skills: SkillView[];
}

/** Единая функция маппинга для списка навыков, архивации и смены статуса. */
export function toSkillView(row: SkillRow): SkillView {
    return { ...row, nextStatuses: [...SkillStatus.allowedNext(row.status)] };
}

/** `toSkillView` + заявки как есть (null сохраняется, порядок не меняется). */
export function toSkillDetailView(
    row: SkillRow,
    requests: LinkedRequestView[] | null,
): SkillDetailView {
    return { ...toSkillView(row), requests };
}
