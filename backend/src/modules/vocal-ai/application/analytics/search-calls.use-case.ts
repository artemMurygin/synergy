import type { CallSearchItem } from '../../domain/analytics/analytics-results';
import type { FilterEcho } from '../../domain/analytics/filter-echo';
import type { UnlinkedEmployees } from '../../domain/analytics/unlinked-employees';
import type { SearchSpec } from '../../domain/analytics/search-spec.value-object';
import type { CallAnalyticsQueryPort } from '../../domain/ports/call-analytics-query.port';
import type { OrgStructurePort } from '../../domain/ports/org-structure.port';
import { ResolveCallFilterUseCase } from './resolve-call-filter.use-case';
import type {
    ResolveCallFilterInput,
    ResolveCallFilterResult,
} from './resolve-call-filter.use-case';

export type SearchCallsResult =
    | {
          kind: 'ok';
          calls: CallSearchItem[];
          total: number;
          echo: FilterEcho;
          unlinked: UnlinkedEmployees;
      }
    | Exclude<ResolveCallFilterResult, { kind: 'ok' }>;

export class SearchCallsUseCase {
    private readonly resolver: ResolveCallFilterUseCase;

    constructor(
        private readonly query: CallAnalyticsQueryPort,
        org: OrgStructurePort,
    ) {
        this.resolver = new ResolveCallFilterUseCase(query, org);
    }

    async execute(
        input: ResolveCallFilterInput,
        spec: SearchSpec,
        actorUserId: string,
    ): Promise<SearchCallsResult> {
        const resolved = await this.resolver.execute(input, actorUserId);
        if (resolved.kind !== 'ok') return resolved;
        const { calls, total } = await this.query.search(resolved.filter, spec);
        return { kind: 'ok', calls, total, echo: resolved.echo, unlinked: resolved.unlinked };
    }
}
