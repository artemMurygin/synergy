import { Entity } from '../../../../../shared/ddd';
import { ArgumentInvalidError } from '../../../../../shared/errors';

export interface ReferenceSpaceProps {
    spaceId: number;
    campaignId: number;
    title: string;
    description: string | null;
    createdAt: Date | null;
    isActive: boolean;
}

export class ReferenceSpace extends Entity<ReferenceSpaceProps> {
    static create(props: ReferenceSpaceProps): ReferenceSpace {
        return new ReferenceSpace({ id: String(props.spaceId), props: { ...props } });
    }

    get spaceId(): number {
        return this.props.spaceId;
    }

    get campaignId(): number {
        return this.props.campaignId;
    }

    get title(): string {
        return this.props.title;
    }

    get description(): string | null {
        return this.props.description;
    }

    get sourceCreatedAt(): Date | null {
        return this.props.createdAt;
    }

    get isActive(): boolean {
        return this.props.isActive;
    }

    validate(): void {
        if (!Number.isInteger(this.props.spaceId) || !Number.isInteger(this.props.campaignId)) {
            throw new ArgumentInvalidError('Space and campaign ids must be integers');
        }
        if (this.props.title.trim() === '') {
            throw new ArgumentInvalidError('Space title must not be blank');
        }
    }
}
