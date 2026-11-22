import type { CallSections } from '../../domain/analytics/analytics-results';
import type { CallSectionsSpec } from '../../domain/analytics/call-sections-spec.value-object';
import { CallNotFoundError } from '../../domain/errors';
import type { CallAnalyticsQueryPort } from '../../domain/ports/call-analytics-query.port';
import type { CallId } from '../../domain/value-objects/call-id.value-object';

export class GetCallSectionsUseCase {
    constructor(private readonly query: CallAnalyticsQueryPort) {}

    async execute(callId: CallId, spec: CallSectionsSpec): Promise<CallSections> {
        const sections = await this.query.getSections(callId, spec);
        if (sections === null) throw new CallNotFoundError(callId);
        return sections;
    }
}
