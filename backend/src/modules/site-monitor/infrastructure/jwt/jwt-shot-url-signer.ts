import { JwtService } from '@nestjs/jwt';
import { SHOT_SIDES } from '../../domain/block-shot';
import { ShotUrlSignerPort, type ShotTokenClaims } from '../../domain/ports/shot-url-signer.port';

export interface JwtShotUrlSignerOptions {
    /** `SITE_MONITOR_SHOT_URL_SECRET`. */
    secret: string;
    clock: { now(): Date };
}

const ALGORITHM = 'HS256';
// Токен снимка не взаимозаменяем с другими JWT приложения даже при общем секрете.
const AUDIENCE = 'site-monitor-shot';

/** Подписанные ссылки на снимки: JWT HS256 с `{cardRowId, blockKey, side}`. */
export class JwtShotUrlSigner extends ShotUrlSignerPort {
    private readonly jwt: JwtService;

    constructor(private readonly options: JwtShotUrlSignerOptions) {
        super();
        this.jwt = new JwtService({ secret: options.secret });
    }

    sign(claims: ShotTokenClaims, expiresAt: Date): string {
        const nowSec = Math.floor(this.options.clock.now().getTime() / 1000);
        return this.jwt.sign(
            {
                cardRowId: claims.cardRowId,
                blockKey: claims.blockKey,
                side: claims.side,
                aud: AUDIENCE,
                iat: nowSec,
                exp: Math.floor(expiresAt.getTime() / 1000),
            },
            { algorithm: ALGORITHM },
        );
    }

    verify(token: string): ShotTokenClaims | null {
        try {
            const payload = this.jwt.verify<Partial<Record<keyof ShotTokenClaims, unknown>>>(
                token,
                {
                    algorithms: [ALGORITHM],
                    audience: AUDIENCE,
                    clockTimestamp: Math.floor(this.options.clock.now().getTime() / 1000),
                },
            );
            const { cardRowId, blockKey, side } = payload;
            const knownSide = SHOT_SIDES.find((candidate) => candidate === side);
            if (typeof cardRowId !== 'string' || typeof blockKey !== 'string') return null;
            if (knownSide === undefined) return null;
            return { cardRowId, blockKey, side: knownSide };
        } catch {
            return null;
        }
    }
}
