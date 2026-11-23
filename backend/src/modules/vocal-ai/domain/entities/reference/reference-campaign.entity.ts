import { Entity } from '../../../../../shared/ddd';
import { ArgumentInvalidError } from '../../../../../shared/errors';

export interface ReferenceCampaignProps {
    campaignId: number;
    title: string;
}

export class ReferenceCampaign extends Entity<ReferenceCampaignProps> {
    static create(props: ReferenceCampaignProps): ReferenceCampaign {
        return new ReferenceCampaign({ id: String(props.campaignId), props: { ...props } });
    }

    get campaignId(): number {
        return this.props.campaignId;
    }

    get title(): string {
        return this.props.title;
    }

    validate(): void {
        if (!Number.isInteger(this.props.campaignId)) {
            throw new ArgumentInvalidError('Campaign id must be an integer');
        }
        if (this.props.title.trim() === '') {
            throw new ArgumentInvalidError('Campaign title must not be blank');
        }
    }
}
