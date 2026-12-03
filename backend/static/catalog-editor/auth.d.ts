export interface CurrentUser {
    id?: string;
    login?: string;
    fullName?: string;
    permissions?: { permission: string; scope?: string }[];
    [key: string]: unknown;
}
export class AuthError extends Error {
    status: number;
    code: string | null;
}
export function getAccessToken(): string | null;
export function login(login: string, password: string): Promise<CurrentUser>;
export function refreshAccessToken(): Promise<string | null>;
export function restoreSession(): Promise<CurrentUser | null>;
export function logout(): Promise<void>;
export function hasCatalogEdit(me: CurrentUser | null | undefined): boolean;
