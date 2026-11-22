import type { DetailText } from './detail-text';
import type { PriorUsage } from './prior-usage';
import type { ProcessText } from './process-text';

/** Поля анкеты v2: задаются только вместе. */
export class IdeaDetails {
    private constructor(
        readonly desiredOutcome: ProcessText,
        readonly dataSources: DetailText,
        readonly companyBenefit: DetailText,
        readonly priorUsage: PriorUsage,
    ) {}

    static of(input: {
        desiredOutcome: ProcessText;
        dataSources: DetailText;
        companyBenefit: DetailText;
        priorUsage: PriorUsage;
    }): IdeaDetails {
        return new IdeaDetails(
            input.desiredOutcome,
            input.dataSources,
            input.companyBenefit,
            input.priorUsage,
        );
    }
}
