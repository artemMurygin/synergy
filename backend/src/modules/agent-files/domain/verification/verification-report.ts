import { InvalidDocumentSpecError } from '../errors';
import {
    DESIGN_CRITERIA,
    DESIGN_CRITERION_LABEL,
    type DesignAssessment,
} from './design-assessment';
import { type DocumentIssue } from './document-issue';

export type VerificationStatus = 'accepted' | 'issues' | 'design_issues' | 'visual_skipped';

/** Итог проверки офисного файла. */
export class VerificationReport {
    private constructor(
        readonly status: VerificationStatus,
        readonly issues: readonly DocumentIssue[],
        readonly reviewedPages: readonly number[],
        readonly totalPages: number,
        readonly skipReason: string | null,
        readonly design?: DesignAssessment,
    ) {}

    /** Статус по правилу: дефекты → issues; без дефектов и итог ниже порога → design_issues; иначе accepted. */
    static evaluate(input: {
        issues: readonly DocumentIssue[];
        design?: DesignAssessment;
        threshold: number;
        reviewedPages: readonly number[];
        totalPages: number;
    }): VerificationReport {
        if (input.issues.length > 0) {
            return new VerificationReport(
                'issues',
                input.issues,
                input.reviewedPages,
                input.totalPages,
                null,
                input.design,
            );
        }
        const below = input.design?.isBelow(input.threshold) === true;
        return new VerificationReport(
            below ? 'design_issues' : 'accepted',
            [],
            input.reviewedPages,
            input.totalPages,
            null,
            input.design,
        );
    }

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
        else if (this.status === 'design_issues')
            lines.push('Есть замечания по оформлению: дефектов нет, но оценка ниже порога.');
        else {
            lines.push(
                `Визуальная оценка не выполнена (${String(this.skipReason)}): внешний вид не проверен.`,
            );
            if (this.issues.length > 0)
                lines.push(`Найдены замечания (${String(this.issues.length)}):`);
        }
        this.issues.forEach((issue, i) => lines.push(`${String(i + 1)}. ${issue.toText()}`));
        if (this.design !== undefined && this.status !== 'visual_skipped') {
            const parts = DESIGN_CRITERIA.map(
                (c) => `${c} (${DESIGN_CRITERION_LABEL[c]}) ${String(this.design?.scores[c])}`,
            );
            lines.push(`Оценки оформления (1-5): ${parts.join('; ')}.`);
            lines.push(`Итог оформления: ${String(this.design.overall)}.`);
            if (this.design.recommendations.length > 0) {
                lines.push('Рекомендации по оформлению:');
                this.design.recommendations.forEach((r, i) =>
                    lines.push(`${String(i + 1)}. ${r.toText()}`),
                );
            }
        }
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
