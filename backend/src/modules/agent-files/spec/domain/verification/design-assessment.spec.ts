import { describe, expect, it } from 'vitest';
import { InvalidDocumentSpecError } from '../../../domain/errors';
import { DESIGN_CRITERIA, DesignAssessment } from '../../../domain/verification/design-assessment';
import { DocumentIssue } from '../../../domain/verification/document-issue';

const scores = {
    hierarchy: 5,
    readability: 4,
    spacing: 3,
    consistency: 5,
    expressiveness: 4,
    fitness: 5,
};

describe('DesignAssessment', () => {
    it('содержит шесть критериев', () => {
        expect([...DESIGN_CRITERIA].sort()).toEqual([
            'consistency',
            'expressiveness',
            'fitness',
            'hierarchy',
            'readability',
            'spacing',
        ]);
    });

    it('overall равен минимальной оценке', () => {
        expect(DesignAssessment.of({ scores, recommendations: [] }).overall).toBe(3);
    });

    it('isBelow сравнивает итог со строгим порогом', () => {
        const a = DesignAssessment.of({ scores, recommendations: [] });
        expect(a.isBelow(4)).toBe(true);
        expect(a.isBelow(3)).toBe(false);
    });

    it('отвергает оценку вне 1..5, нецелую и отсутствующий критерий', () => {
        expect(() =>
            DesignAssessment.of({ scores: { ...scores, spacing: 0 }, recommendations: [] }),
        ).toThrow(InvalidDocumentSpecError);
        expect(() =>
            DesignAssessment.of({ scores: { ...scores, spacing: 6 }, recommendations: [] }),
        ).toThrow(InvalidDocumentSpecError);
        expect(() =>
            DesignAssessment.of({ scores: { ...scores, spacing: 3.5 }, recommendations: [] }),
        ).toThrow(InvalidDocumentSpecError);
        const { fitness: _omit, ...rest } = scores;
        expect(() => DesignAssessment.of({ scores: rest as never, recommendations: [] })).toThrow(
            InvalidDocumentSpecError,
        );
    });

    it('сохраняет рекомендации', () => {
        const rec = DocumentIssue.of({
            source: 'visual',
            kind: 'design',
            page: 2,
            location: null,
            description: 'увеличить поля',
        });
        expect(DesignAssessment.of({ scores, recommendations: [rec] }).recommendations).toEqual([
            rec,
        ]);
    });
});
