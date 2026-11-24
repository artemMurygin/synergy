import type { Role } from './role';

export interface AccessClaims {
    /** User id. */
    sub: string;
    /** Auth session id. */
    sid: string;
    /** mustChangePassword. */
    mcp: boolean;
    /**
     * System role keys (`system_key` of `admin`/`developer`) at issue time, used by guards.
     * Permissions never go into the token: they are computed per request.
     * Always an array after verify(); absent in legacy tokens.
     */
    rol: Role[];
    jti: string;
    /** Expiry, seconds since epoch. */
    exp: number;
}
