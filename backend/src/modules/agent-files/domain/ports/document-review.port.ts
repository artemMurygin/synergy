import type { GoogleFileKind } from '../google/google-file-kind';
import type { DocumentIssue } from '../verification/document-issue';

/** Визуальная оценка страниц моделью по чек-листу; изображения дальше не уходят. */
export abstract class DocumentReviewPort {
    abstract review(input: {
        kind: GoogleFileKind;
        images: { page: number; jpeg: Buffer }[];
    }): Promise<{ status: 'accepted' | 'issues'; issues: DocumentIssue[] }>;
}
