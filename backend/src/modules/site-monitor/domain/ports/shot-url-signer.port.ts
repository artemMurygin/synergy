import type { ShotSide } from '../block-shot';

export interface ShotTokenClaims {
    cardRowId: string;
    blockKey: string;
    side: ShotSide;
}

export abstract class ShotUrlSignerPort {
    abstract sign(claims: ShotTokenClaims, expiresAt: Date): string;
    /** null для истёкшего, поддельного или чужого токена. */
    abstract verify(token: string): ShotTokenClaims | null;
}
