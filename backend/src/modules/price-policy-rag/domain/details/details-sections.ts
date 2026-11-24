import { DetailsAllMultipleIdsError, InvalidDetailsSectionError } from '../errors';

export const PROGRAM_DETAILS_SECTIONS = [
    'overview',
    'prices',
    'exams',
    'about',
    'disciplines',
    'careers',
    'practice',
    'teachers',
    'advantages',
    'alumni',
    'study_process',
    'graduation',
    'facilities',
    'extra',
    'goals',
    'teaching_career',
    'academic_degree',
    'freshman_kit',
    'qualification',
    'documents',
] as const;

export const COURSE_DETAILS_SECTIONS = [
    'overview',
    'prices',
    'about',
    'audience',
    'disciplines',
    'practice',
    'teachers',
    'advantages',
    'study_process',
    'goals',
    'alumni',
    'faq',
    'admission_documents',
    'documents',
] as const;

export type DetailsEntity = 'program' | 'course';
export type ProgramDetailsSection = (typeof PROGRAM_DETAILS_SECTIONS)[number];
export type CourseDetailsSection = (typeof COURSE_DETAILS_SECTIONS)[number];
/** Раздел деталей (источник zod-enum схемы инструмента). */
export type DetailsSection = ProgramDetailsSection | CourseDetailsSection;

export function sectionsOf(entity: DetailsEntity): readonly DetailsSection[] {
    return entity === 'program' ? PROGRAM_DETAILS_SECTIONS : COURSE_DETAILS_SECTIONS;
}

/** Поле `fields` запроса деталей: `'all'` (все разделы одной записи) или явный список. */
export type DetailsFields = 'all' | readonly DetailsSection[];

export interface ResolvedDetailsSections {
    /** Разделы в порядке выдачи; `overview` всегда первый. */
    readonly sections: readonly DetailsSection[];
    /** Пустые разделы опускаются (режим `'all'`), иначе в них «нет данных». */
    readonly omitEmpty: boolean;
}

export function resolveDetailsSections(
    entity: DetailsEntity,
    fields: DetailsFields,
    idsCount: number,
): ResolvedDetailsSections {
    const allowed = sectionsOf(entity);
    if (fields === 'all') {
        if (idsCount > 1) throw new DetailsAllMultipleIdsError(idsCount);
        return { sections: allowed, omitEmpty: true };
    }
    const invalid = fields.filter((field) => !allowed.includes(field));
    if (invalid.length > 0) throw new InvalidDetailsSectionError(entity, invalid, allowed);
    const sections: DetailsSection[] = ['overview'];
    for (const field of fields) if (!sections.includes(field)) sections.push(field);
    return { sections, omitEmpty: false };
}
