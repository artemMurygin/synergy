export interface RecordColumn {
    id: string;
    title: string;
    width: number;
    align: 'left' | 'right';
    sort?: 'source_id' | 'title' | 'updated_at';
}
export const PROGRAM_COLUMNS: RecordColumn[];
export const COURSE_COLUMNS: RecordColumn[];
export function recordColumns(kind: string): RecordColumn[];
export function formatAmount(value: number | null | undefined): string;
export function formatPriceRange(min: number | null, max: number | null): string;
export function formatEdited(
    mark: { updatedBy: string | null; updatedAt: string | null },
    now?: Date,
): { edited: boolean; by: string; at: string };
export function escapeText(value: unknown): string;
export function textOrDash(value: unknown): string;
export function flexWidths(
    available: number,
    bounds: { level: [number, number]; organisation: [number, number] },
): { title: number; level: number; organisation: number };
