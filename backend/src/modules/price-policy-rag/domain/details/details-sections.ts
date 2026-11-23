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
