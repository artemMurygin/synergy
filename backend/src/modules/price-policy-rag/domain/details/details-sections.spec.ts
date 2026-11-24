import { describe, expect, it } from 'vitest';
import { DetailsAllMultipleIdsError, InvalidDetailsSectionError } from '../errors';
import {
    COURSE_DETAILS_SECTIONS,
    PROGRAM_DETAILS_SECTIONS,
    resolveDetailsSections,
    sectionsOf,
} from './details-sections';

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
            'goals',
            'teaching_career',
            'academic_degree',
            'freshman_kit',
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

    describe('resolveDetailsSections', () => {
        it("'all' раскрывается во все разделы сущности с omitEmpty", () => {
            expect(resolveDetailsSections('program', 'all', 1)).toEqual({
                sections: PROGRAM_DETAILS_SECTIONS,
                omitEmpty: true,
            });
            expect(resolveDetailsSections('course', 'all', 1)).toEqual({
                sections: COURSE_DETAILS_SECTIONS,
                omitEmpty: true,
            });
        });

        it("'all' при нескольких id - DetailsAllMultipleIdsError", () => {
            expect(() => resolveDetailsSections('program', 'all', 2)).toThrow(
                DetailsAllMultipleIdsError,
            );
            expect(() => resolveDetailsSections('program', 'all', 2)).toThrow(/одной записи/);
        });

        it('список разделов: overview первым, без дублей, omitEmpty=false', () => {
            expect(resolveDetailsSections('program', ['prices', 'exams', 'prices'], 3)).toEqual({
                sections: ['overview', 'prices', 'exams'],
                omitEmpty: false,
            });
        });

        it('раздел чужой сущности - InvalidDetailsSectionError с перечнем', () => {
            expect(() => resolveDetailsSections('program', ['faq'], 1)).toThrow(
                InvalidDetailsSectionError,
            );
            expect(() => resolveDetailsSections('course', ['exams'], 1)).toThrow(/overview/);
        });
    });
});
