export class ApiError extends Error {
    status: number;
    code: string | null;
    fieldErrors: Record<string, string>;
    entity: unknown;
    usageCount: number | null;
}
export interface ApiClient {
    send(command: { method: string; path: string; body?: unknown }): Promise<unknown>;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    [method: string]: (...args: any[]) => Promise<unknown>;
}
export function createApiClient(options: {
    getToken: () => string | null;
    refresh: () => Promise<string | null>;
}): ApiClient;
