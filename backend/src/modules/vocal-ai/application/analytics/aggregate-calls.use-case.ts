import type { AggregateRow } from '../../domain/analytics/analytics-results';
import type { AggregationSpec } from '../../domain/analytics/aggregation-spec.value-object';
import type { FilterEcho } from '../../domain/analytics/filter-echo';
import type { UnlinkedEmployees } from '../../domain/analytics/unlinked-employees';
import type { OrgSnapshot } from '../../domain/analytics/org-snapshot';
import type { CallAnalyticsQueryPort } from '../../domain/ports/call-analytics-query.port';
import type { OrgStructurePort } from '../../domain/ports/org-structure.port';
import { ResolveCallFilterUseCase } from './resolve-call-filter.use-case';
import type {
    ResolveCallFilterInput,
    ResolveCallFilterResult,
} from './resolve-call-filter.use-case';

export type AggregateCallsResult =
    | {
          kind: 'ok';
          rows: AggregateRow[];
          totals: AggregateRow;
          totalRows: number;
          unsupportedProblemRuleProjects: { projectId: string; title: string }[];
          echo: FilterEcho;
          unlinked: UnlinkedEmployees;
      }
    | Exclude<ResolveCallFilterResult, { kind: 'ok' }>;

export class AggregateCallsUseCase {
    private readonly resolver: ResolveCallFilterUseCase;

    constructor(
        private readonly query: CallAnalyticsQueryPort,
        private readonly org: OrgStructurePort,
    ) {
        this.resolver = new ResolveCallFilterUseCase(query, org);
    }

    async execute(
        input: ResolveCallFilterInput,
        spec: AggregationSpec,
        actorUserId: string,
    ): Promise<AggregateCallsResult> {
        const resolved = await this.resolver.execute(input, actorUserId);
        if (resolved.kind !== 'ok') return resolved;

        const needsOrg =
            (input.departments?.length ?? 0) > 0 || spec.groupBy.includes('department');
        let snapshot: OrgSnapshot | null = null;
        if (needsOrg) {
            snapshot = await this.org.snapshot();
            const known = await this.query.knownEmployeeKeys([
                ...snapshot.departmentByEmail.keys(),
            ]);
            if (known.length === 0) return { kind: 'org_structure_missing' };
        }

        const { rows, totals, totalRows } = await this.query.aggregate(
            resolved.filter,
            spec,
            snapshot,
        );
        const unsupportedProblemRuleProjects = await this.query.unsupportedProblemRuleProjects(
            resolved.filter,
        );
        return {
            kind: 'ok',
            rows,
            totals,
            totalRows,
            unsupportedProblemRuleProjects,
            echo: resolved.echo,
            unlinked: resolved.unlinked,
        };
    }
}
