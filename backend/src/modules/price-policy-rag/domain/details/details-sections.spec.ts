import { describe, expect, it } from 'vitest';
import { COURSE_DETAILS_SECTIONS, PROGRAM_DETAILS_SECTIONS, sectionsOf } from './details-sections';

describe('перечни разделов деталей', () => {
    it('разделы программы', () => {
        expect(PROGRAM_DETAILS_SECTIONS).toEqual([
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
        ]);
    });

    it('разделы курса', () => {
        expect(COURSE_DETAILS_SECTIONS).toEqual([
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
        ]);
    });

    it('sectionsOf выбирает перечень по сущности', () => {
        expect(sectionsOf('program')).toBe(PROGRAM_DETAILS_SECTIONS);
        expect(sectionsOf('course')).toBe(COURSE_DETAILS_SECTIONS);
    });

    it('в перечне программы нет разделов курса и наоборот', () => {
        expect(PROGRAM_DETAILS_SECTIONS).not.toContain('audience');
        expect(COURSE_DETAILS_SECTIONS).not.toContain('exams');
    });
});
