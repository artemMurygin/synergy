import { Entity } from '../../../../../shared/ddd';
import { ArgumentInvalidError } from '../../../../../shared/errors';

export interface MetricGroupProps {
    groupId: string;
    projectId: string;
    name: string;
    color: string | null;
    isActive: boolean;
}

export class MetricGroup extends Entity<MetricGroupProps> {
    static create(props: MetricGroupProps): MetricGroup {
        return new MetricGroup({ id: props.groupId, props: { ...props } });
    }

    get groupId(): string {
        return this.id;
    }

    get projectId(): string {
        return this.props.projectId;
    }

    get name(): string {
        return this.props.name;
    }

    get color(): string | null {
        return this.props.color;
    }

    get isActive(): boolean {
        return this.props.isActive;
    }

    validate(): void {
        if (this.id.trim() === '' || this.props.projectId.trim() === '') {
            throw new ArgumentInvalidError('Metric group and project ids must not be blank');
        }
        if (this.props.name.trim() === '') {
            throw new ArgumentInvalidError('Metric group name must not be blank');
        }
    }
}
