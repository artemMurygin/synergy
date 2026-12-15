import { describe, expect, it } from 'vitest';
import { DocumentIssue } from '../../../domain/verification/document-issue';
import { DesignAssessment } from '../../../domain/verification/design-assessment';
import { VerificationReport } from '../../../domain/verification/verification-report';

const cellIssue = DocumentIssue.of({
    source: 'deterministic',
    kind: 'formula_error',
    page: null,
    location: 'Лист1!B2',
    description: '#REF!',
});
const pageIssue = DocumentIssue.of({
    source: 'visual',
    kind: 'clipping',
    page: 3,
    location: null,
    description: 'текст обрезан',
});

describe('DocumentIssue', () => {
    it('toText показывает лист и ячейку', () => {
        expect(cellIssue.toText()).toContain('Лист1!B2');
        expect(cellIssue.toText()).toContain('#REF!');
    });
    it('toText показывает номер страницы', () => {
        expect(pageIssue.toText()).toContain('3');
        expect(pageIssue.toText()).toContain('текст обрезан');
    });
});

describe('VerificationReport', () => {
    it('accepted без замечаний', () => {
        const r = VerificationReport.accepted({ reviewedPages: [1, 2], totalPages: 2 });
        expect(r.status).toBe('accepted');
        expect(r.issues).toEqual([]);
        expect(() =>
            VerificationReport.accepted({
                reviewedPages: [1],
                totalPages: 1,
                issues: [pageIssue],
            } as never),
        ).toThrow();
    });

    it('issues требует хотя бы одно замечание', () => {
        expect(() =>
            VerificationReport.withIssues({ issues: [], reviewedPages: [1], totalPages: 1 }),
        ).toThrow();
        const r = VerificationReport.withIssues({
            issues: [pageIssue],
            reviewedPages: [1, 3],
            totalPages: 5,
        });
        expect(r.status).toBe('issues');
        expect(r.issues).toHaveLength(1);
    });

    it('visual_skipped требует причину и сохраняет детерминированные замечания', () => {
        expect(() =>
            VerificationReport.visualSkipped({ reason: '', issues: [], totalPages: 1 }),
        ).toThrow();
        const r = VerificationReport.visualSkipped({
            reason: 'модель недоступна',
            issues: [cellIssue],
            totalPages: 4,
        });
        expect(r.status).toBe('visual_skipped');
        expect(r.skipReason).toBe('модель недоступна');
        expect(r.issues).toEqual([cellIssue]);
        expect(r.reviewedPages).toEqual([]);
        expect(r.toText()).toContain('внешний вид не проверен');
        expect(r.toText()).toContain('Лист1!B2');
    });

    it('toText перечисляет замечания, оценённые страницы и общее число', () => {
        const r = VerificationReport.withIssues({
            issues: [cellIssue, pageIssue],
            reviewedPages: [1, 3],
            totalPages: 5,
        });
        const text = r.toText();
        expect(text).toContain('Лист1!B2');
        expect(text).toContain('текст обрезан');
        expect(text).toContain('1, 3');
        expect(text).toContain('5');
    });

    it('accepted в toText содержит страницы и общее число', () => {
        const text = VerificationReport.accepted({ reviewedPages: [1, 2], totalPages: 2 }).toText();
        expect(text).toContain('1, 2');
        expect(text).toContain('2');
    });
});

const design = (min: number): DesignAssessment =>
    DesignAssessment.of({
        scores: {
            hierarchy: 5,
            readability: 5,
            spacing: min,
            consistency: 5,
            expressiveness: 5,
            fitness: 5,
        },
        recommendations: [
            DocumentIssue.of({
                source: 'visual',
                kind: 'design',
                page: 4,
                location: null,
                description: 'слабый контраст заголовка',
            }),
        ],
    });
const base = { reviewedPages: [1, 4], totalPages: 5 };

describe('VerificationReport.evaluate', () => {
    it('дефекты дают issues даже при низких оценках', () => {
        const r = VerificationReport.evaluate({
            issues: [pageIssue],
            design: design(2),
            threshold: 4,
            ...base,
        });
        expect(r.status).toBe('issues');
        expect(r.design?.overall).toBe(2);
    });

    it('без дефектов и ниже порога даёт design_issues', () => {
        const r = VerificationReport.evaluate({
            issues: [],
            design: design(3),
            threshold: 4,
            ...base,
        });
        expect(r.status).toBe('design_issues');
        expect(r.toText()).toContain('замечания по оформлению');
        expect(r.toText()).toContain('слабый контраст заголовка');
        expect(r.toText()).toContain('4');
    });

    it('без дефектов и не ниже порога даёт accepted с оценками в тексте', () => {
        const r = VerificationReport.evaluate({
            issues: [],
            design: design(4),
            threshold: 4,
            ...base,
        });
        expect(r.status).toBe('accepted');
        expect(r.toText()).toContain('hierarchy');
        expect(r.toText()).toContain('Итог');
    });

    it('без оценки оформления и без дефектов принято', () => {
        const r = VerificationReport.evaluate({ issues: [], threshold: 4, ...base });
        expect(r.status).toBe('accepted');
        expect(r.design).toBeUndefined();
    });

    it('visual_skipped не содержит оценки оформления', () => {
        const r = VerificationReport.visualSkipped({ reason: 'x', issues: [], totalPages: 1 });
        expect(r.design).toBeUndefined();
        expect(r.toText()).not.toContain('Итог');
    });
});
