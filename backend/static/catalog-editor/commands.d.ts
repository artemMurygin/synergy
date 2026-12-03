export interface Command {
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    path: string;
    body?: Record<string, unknown>;
}
export function toRecordCommand(edit: Record<string, unknown>): Command;
export function toReferenceCommand(edit: Record<string, unknown>): Command;
