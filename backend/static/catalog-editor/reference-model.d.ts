export interface OrderPatch {
    id: number;
    sortOrder: number;
}
export const GROUP_CODES: readonly string[];
export const GROUP_LABELS: Readonly<Record<string, string>>;
export const DICTIONARY_META: Readonly<
    Record<
        string,
        {
            key: string;
            kind: string;
            title: string;
            nominative: string;
            createLabel: string;
            hint: string;
            usageLabel: string;
            groups: boolean;
        }
    >
>;
export function swapOrder(
    entries: readonly OrderPatch[],
    id: number,
    direction: 'up' | 'down',
): [OrderPatch, OrderPatch] | null;
export function toggleGroup(groups: readonly string[] | undefined, code: string): string[];
export function needsImpact(edit: { entity: string; field?: string }): boolean;
export function impactEntityOf(edit: { entity: string; dictionary?: string }): string;
export function impactSummary(impact: { programs: number; courses: number }): {
    programs: number;
    courses: number;
    total: number;
};
export function canDeleteOrganisation(org: { programsCount: number; coursesCount: number }): boolean;
export function canDeleteProject(project: { programsCount: number }): boolean;
export function formatEdited(
    author: string | null,
    updatedAt: string | null,
    now?: Date,
): { author: string | null; when: string } | null;
