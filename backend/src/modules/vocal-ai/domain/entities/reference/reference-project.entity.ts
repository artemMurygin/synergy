import { Entity } from '../../../../../shared/ddd';
import { ArgumentInvalidError } from '../../../../../shared/errors';
import type { ProjectSettings } from '../../value-objects/project-settings.value-object';

export interface ReferenceProjectProps {
    projectId: string;
    spaceId: number | null;
    title: string;
    description: string | null;
    totalCalls: number | null;
    settings: ProjectSettings;
    isActive: boolean;
}

export class ReferenceProject extends Entity<ReferenceProjectProps> {
    static create(props: ReferenceProjectProps): ReferenceProject {
        return new ReferenceProject({ id: props.projectId, props: { ...props } });
    }

    get projectId(): string {
        return this.id;
    }

    get spaceId(): number | null {
        return this.props.spaceId;
    }

    get title(): string {
        return this.props.title;
    }

    get description(): string | null {
        return this.props.description;
    }

    get totalCalls(): number | null {
        return this.props.totalCalls;
    }

    get settings(): ProjectSettings {
        return this.props.settings;
    }

    get isActive(): boolean {
        return this.props.isActive;
    }

    validate(): void {
        if (this.id.trim() === '') {
            throw new ArgumentInvalidError('Reference project id must not be blank');
        }
        if (this.props.title.trim() === '') {
            throw new ArgumentInvalidError('Reference project title must not be blank');
        }
    }
}
