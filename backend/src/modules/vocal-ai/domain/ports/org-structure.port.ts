import type { OrgSnapshot } from '../analytics/org-snapshot';

export interface OrgStructurePort {
    /** Текущий снимок оргструктуры: отделы и сопоставление email -> отдел. */
    snapshot(): Promise<OrgSnapshot>;
}

export const ORG_STRUCTURE_PORT = Symbol('OrgStructurePort');
