import { InvalidDocumentSpecError } from '../errors';
import { type DocumentIssue } from './document-issue';

export type VerificationStatus = 'accepted' | 'issues' | 'visual_skipped';

/** Итог проверки офисного файла. */
export class VerificationReport {
    private constructor(
        readonly status: VerificationStatus,
        readonly issues: readonly DocumentIssue[],
        readonly reviewedPages: readonly number[],
        readonly totalPages: number,
        readonly skipReason: string | null,
    ) {}

    static accepted(input: {
        reviewedPages: readonly number[];
        totalPages: number;
    }): VerificationReport {
        const extra = (input as { issues?: readonly DocumentIssue[] }).issues;
        if (extra && extra.length > 0) {
            throw new InvalidDocumentSpecError('Отчёт «принято» не может содержать замечаний');
        }
        return new VerificationReport('accepted', [], input.reviewedPages, input.totalPages, null);
    }

    static withIssues(input: {
        issues: readonly DocumentIssue[];
        reviewedPages: readonly number[];
        totalPages: number;
    }): VerificationReport {
        if (input.issues.length === 0) {
            throw new InvalidDocumentSpecError(
                'Отчёт с замечаниями должен содержать хотя бы одно замечание',
            );
        }
        return new VerificationReport(
            'issues',
            input.issues,
            input.reviewedPages,
            input.totalPages,
            null,
        );
    }

    static visualSkipped(input: {
        reason: string;
        issues: readonly DocumentIssue[];
        totalPages: number;
    }): VerificationReport {
        if (input.reason.trim() === '') {
            throw new InvalidDocumentSpecError('Для пропуска визуальной оценки нужна причина');
        }
        return new VerificationReport(
            'visual_skipped',
            input.issues,
            [],
            input.totalPages,
            input.reason,
        );
    }

    toText(): string {
        const lines: string[] = [];
        if (this.status === 'accepted') lines.push('Проверка пройдена: замечаний нет.');
        else if (this.status === 'issues')
            lines.push(`Найдены замечания (${String(this.issues.length)}):`);
        else {
            lines.push(
                `Визуальная оценка не выполнена (${String(this.skipReason)}): внешний вид не проверен.`,
            );
            if (this.issues.length > 0)
                lines.push(`Найдены замечания (${String(this.issues.length)}):`);
        }
        this.issues.forEach((issue, i) => lines.push(`${String(i + 1)}. ${issue.toText()}`));
        if (this.status !== 'visual_skipped') {
            lines.push(
                `Оценены страницы: ${this.reviewedPages.join(', ') || 'нет'}; всего страниц/слайдов: ${String(this.totalPages)}.`,
            );
        } else {
            lines.push(`Всего страниц/слайдов: ${String(this.totalPages)}.`);
        }
        return lines.join('\n');
    }
}
