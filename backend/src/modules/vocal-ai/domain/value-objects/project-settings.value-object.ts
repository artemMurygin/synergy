import { ValueObject } from '../../../../shared/ddd';
import { ArgumentInvalidError } from '../../../../shared/errors';

export interface ProjectFieldTitles {
    field1: string | null;
    field2: string | null;
    field3: string | null;
    field4: string | null;
    field5: string | null;
    field6: string | null;
    fieldAi: string | null;
}

/** Rule that marks a call as problematic; `threshold` is null when the project has no threshold. */
export interface ProblemCallRule {
    mode: string;
    threshold: number | null;
    unit: string;
}

export interface ProjectSettingsProps {
    isChecklistActive: boolean;
    connectionId: number | null;
    connectionTitle: string | null;
    fieldTitles: ProjectFieldTitles;
    minMetricScore: number;
    maxMetricScore: number;
    problemCall: ProblemCallRule;
}

export class ProjectSettings extends ValueObject<ProjectSettingsProps> {
    constructor(props: ProjectSettingsProps) {
        super({
            ...props,
            fieldTitles: { ...props.fieldTitles },
            problemCall: { ...props.problemCall },
        });
        Object.freeze(this);
    }

    get isChecklistActive(): boolean {
        return this.props.isChecklistActive;
    }

    get connectionId(): number | null {
        return this.props.connectionId;
    }

    get connectionTitle(): string | null {
        return this.props.connectionTitle;
    }

    get fieldTitles(): ProjectFieldTitles {
        return { ...this.props.fieldTitles };
    }

    get minMetricScore(): number {
        return this.props.minMetricScore;
    }

    get maxMetricScore(): number {
        return this.props.maxMetricScore;
    }

    get problemCall(): ProblemCallRule {
        return { ...this.props.problemCall };
    }

    protected validate({
        minMetricScore,
        maxMetricScore,
        problemCall,
    }: ProjectSettingsProps): void {
        if (!Number.isFinite(minMetricScore) || !Number.isFinite(maxMetricScore)) {
            throw new ArgumentInvalidError('Project metric score bounds must be finite numbers');
        }
        if (minMetricScore > maxMetricScore) {
            throw new ArgumentInvalidError(
                'Project minMetricScore must not be greater than maxMetricScore',
            );
        }
        if (problemCall.mode.trim() === '' || problemCall.unit.trim() === '') {
            throw new ArgumentInvalidError('Problem call mode and unit must not be blank');
        }
        if (problemCall.threshold !== null && !Number.isFinite(problemCall.threshold)) {
            throw new ArgumentInvalidError('Problem call threshold must be finite or null');
        }
    }
}
