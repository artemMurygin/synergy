import { JwtService } from '@nestjs/jwt';
import { describe, expect, it } from 'vitest';
import { JwtShotUrlSigner } from './jwt-shot-url-signer';

const SECRET = 's'.repeat(40);
const NOW = new Date('2026-11-26T12:00:00Z');
const claims = { cardRowId: 'row-1', blockKey: 'changed:0', side: 'old' as const };

function signerAt(now: Date, secret = SECRET): JwtShotUrlSigner {
    return new JwtShotUrlSigner({ secret, clock: { now: () => now } });
}

describe('JwtShotUrlSigner', () => {
    it('round-trips claims', () => {
        const signer = signerAt(NOW);
        const token = signer.sign(claims, new Date(NOW.getTime() + 3600_000));
        expect(signer.verify(token)).toEqual(claims);
    });

    it('signs HS256 with the given expiry', () => {
        const expiresAt = new Date(NOW.getTime() + 3600_000);
        const token = signerAt(NOW).sign(claims, expiresAt);
        const jwt = new JwtService({ secret: SECRET });
        const payload = jwt.decode<{ exp: number }>(token);
        expect(payload.exp).toBe(expiresAt.getTime() / 1000);
        const header = JSON.parse(
            Buffer.from(token.split('.')[0] ?? '', 'base64url').toString(),
        ) as { alg: string };
        expect(header.alg).toBe('HS256');
    });

    it('returns null for an expired token', () => {
        const token = signerAt(NOW).sign(claims, new Date(NOW.getTime() + 3600_000));
        const later = new Date(NOW.getTime() + 3600_000 + 1000);
        expect(signerAt(later).verify(token)).toBeNull();
    });

    it('returns null for a token signed with another secret', () => {
        const token = signerAt(NOW, 'x'.repeat(40)).sign(
            claims,
            new Date(NOW.getTime() + 3600_000),
        );
        expect(signerAt(NOW).verify(token)).toBeNull();
    });

    it('returns null for garbage and tampered payloads', () => {
        const signer = signerAt(NOW);
        expect(signer.verify('not-a-token')).toBeNull();
        const token = signer.sign(claims, new Date(NOW.getTime() + 3600_000));
        const [h, , s] = token.split('.');
        const forged = Buffer.from(
            JSON.stringify({ ...claims, cardRowId: 'row-2', exp: 9999999999 }),
        ).toString('base64url');
        expect(signer.verify(`${h}.${forged}.${s}`)).toBeNull();
    });

    it('returns null when claims have the wrong shape', () => {
        const jwt = new JwtService({ secret: SECRET });
        const token = jwt.sign(
            { cardRowId: 'r', blockKey: 'changed:0', side: 'middle', aud: 'site-monitor-shot' },
            { algorithm: 'HS256', expiresIn: 3600 },
        );
        expect(
            new JwtShotUrlSigner({ secret: SECRET, clock: { now: () => new Date() } }).verify(
                token,
            ),
        ).toBeNull();
    });
});
