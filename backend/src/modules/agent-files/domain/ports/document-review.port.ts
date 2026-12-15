import type { OfficeFileKind } from '../verification/office-file-kind';
import type { DesignAssessment } from '../verification/design-assessment';
import type { DocumentIssue } from '../verification/document-issue';

/** Визуальная оценка страниц моделью: дефекты по контрольному списку и оценка оформления по `rubric`; изображения дальше не уходят. */
export abstract class DocumentReviewPort {
    abstract review(input: {
        kind: OfficeFileKind;
        images: { page: number; jpeg: Buffer }[];
        /** Текст критериев оценки оформления (design-rubric.md). */
        rubric: string;
    }): Promise<{ defects: DocumentIssue[]; design: DesignAssessment }>;
}
