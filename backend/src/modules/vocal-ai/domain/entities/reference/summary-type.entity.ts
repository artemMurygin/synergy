import { Entity } from '../../../../../shared/ddd';
import { ArgumentInvalidError } from '../../../../../shared/errors';

export interface SummaryTypeProps {
    projectId: string | null;
    title: string;
    isActive: boolean;
}

export interface CreateSummaryTypeProps extends SummaryTypeProps {
    summaryTypeId: string;
}

export class SummaryType extends Entity<SummaryTypeProps> {
    static create({ summaryTypeId, ...props }: CreateSummaryTypeProps): SummaryType {
        return new SummaryType({ id: summaryTypeId, props });
    }

    get summaryTypeId(): string {
        return this.id;
    }

    get projectId(): string | null {
        return this.props.projectId;
    }

    get title(): string {
        return this.props.title;
    }

    get isActive(): boolean {
        return this.props.isActive;
    }

    validate(): void {
        if (this.id.trim() === '') {
            throw new ArgumentInvalidError('Summary type id must not be blank');
        }
        if (this.props.title.trim() === '') {
            throw new ArgumentInvalidError('Summary type title must not be blank');
        }
    }
}
