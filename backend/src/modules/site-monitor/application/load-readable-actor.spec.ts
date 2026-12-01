import { describe, expect, it } from 'vitest';
import { SiteMonitorAccessDeniedError } from './errors';
import { loadReadableActor } from './load-readable-actor';
import { SiteMonitorAccessPort } from '../domain/ports/site-monitor-access.port';

class FakeAccess extends SiteMonitorAccessPort {
    allowed = new Set<string>();
    async canRead(userId: string): Promise<boolean> {
        return Promise.resolve(this.allowed.has(userId));
    }
}

describe('loadReadableActor', () => {
    it('returns the actor when the user has the read right', async () => {
        const access = new FakeAccess();
        access.allowed.add('u1');
        await expect(loadReadableActor(access, 'u1')).resolves.toEqual({ userId: 'u1' });
    });

    it('throws SiteMonitorAccessDeniedError without the right', async () => {
        await expect(loadReadableActor(new FakeAccess(), 'u1')).rejects.toBeInstanceOf(
            SiteMonitorAccessDeniedError,
        );
    });

    it('checks the right on every call, so a revoked role takes effect at once', async () => {
        const access = new FakeAccess();
        access.allowed.add('u1');
        await loadReadableActor(access, 'u1');
        access.allowed.delete('u1');
        await expect(loadReadableActor(access, 'u1')).rejects.toBeInstanceOf(
            SiteMonitorAccessDeniedError,
        );
    });
});
