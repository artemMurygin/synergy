import { Entity } from '../../../../../shared/ddd';
import { ArgumentInvalidError } from '../../../../../shared/errors';
import type { MetricGrade } from '../../value-objects/metric-grade.value-object';

export interface MetricProps {
    projectId: string;
    groupId: string | null;
    title: string;
    description: string | null;
    examples: string | null;
    recommendationsPrompt: string | null;
    exceptions: string | null;
    color: string | null;
    minScore: number;
    maxScore: number;
    isSumScore: boolean;
    isRecommendationsActive: boolean;
    isActive: boolean;
    createdAt: Date | null;
    grades: readonly MetricGrade[];
}

export interface CreateMetricProps extends Omit<MetricProps, 'grades'> {
    metricId: string;
    grades: readonly MetricGrade[];
}

export class Metric extends Entity<MetricProps> {
    static create({ metricId, ...props }: CreateMetricProps): Metric {
        return new Metric({ id: metricId, props: { ...props, grades: [...props.grades] } });
    }

    get metricId(): string {
        return this.id;
    }

    get projectId(): string {
        return this.props.projectId;
    }

    get groupId(): string | null {
        return this.props.groupId;
    }

    get title(): string {
        return this.props.title;
    }

    get description(): string | null {
        return this.props.description;
    }

    get examples(): string | null {
        return this.props.examples;
    }

    get recommendationsPrompt(): string | null {
        return this.props.recommendationsPrompt;
    }

    get exceptions(): string | null {
        return this.props.exceptions;
    }

    get color(): string | null {
        return this.props.color;
    }

    get minScore(): number {
        return this.props.minScore;
    }

    get maxScore(): number {
        return this.props.maxScore;
    }

    get isSumScore(): boolean {
        return this.props.isSumScore;
    }

    get isRecommendationsActive(): boolean {
        return this.props.isRecommendationsActive;
    }

    get isActive(): boolean {
        return this.props.isActive;
    }

    get sourceCreatedAt(): Date | null {
        return this.props.createdAt;
    }

    get grades(): readonly MetricGrade[] {
        return [...this.props.grades];
    }

    validate(): void {
        if (this.id.trim() === '' || this.props.projectId.trim() === '') {
            throw new ArgumentInvalidError('Metric and project ids must not be blank');
        }
        if (this.props.title.trim() === '') {
            throw new ArgumentInvalidError('Metric title must not be blank');
        }
        if (!Number.isFinite(this.props.minScore) || !Number.isFinite(this.props.maxScore)) {
            throw new ArgumentInvalidError('Metric score bounds must be finite numbers');
        }
        if (this.props.minScore > this.props.maxScore) {
            throw new ArgumentInvalidError('Metric minScore must not be greater than maxScore');
        }
        const seen = new Set<number>();
        for (const grade of this.props.grades) {
            if (seen.has(grade.value)) {
                throw new ArgumentInvalidError(
                    `Metric ${this.id} has duplicate grade value ${String(grade.value)}`,
                );
            }
            seen.add(grade.value);
        }
    }
}
