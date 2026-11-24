import { describe, expect, it, vi, type Mock } from 'vitest';
import { MeetingTranscript } from '../domain/meeting-transcript';
import { RoleBasedTranscriptAccessPolicy } from './role-based-transcript-access-policy';

const NOW = new Date('2026-11-12T09:00:00Z');
const transcriptOf = (ownerId: string): MeetingTranscript =>
    MeetingTranscript.createPending({
        fileId: '0b9f1c2e-7d4a-4f61-9c3b-2a5e8d7f6a10',
        ownerId,
        now: NOW,
    });

interface Scope {
    isAll: boolean;
    includes(list: readonly string[]): boolean;
}

const all: Scope = { isAll: true, includes: () => true };
const ids = (...owners: string[]): Scope => ({
    isAll: false,
    includes: (list: readonly string[]) => list.some((id) => owners.includes(id)),
});

function policyWith(scopes: Record<string, Scope>): {
    policy: RoleBasedTranscriptAccessPolicy;
    resolve: Mock<(userId: string, permission: string) => Promise<Scope>>;
} {
    const resolve = vi.fn((_userId: string, permission: string) =>
        Promise.resolve(scopes[permission] ?? ids()),
    );
    return { policy: new RoleBasedTranscriptAccessPolicy({ resolve }), resolve };
}

describe('RoleBasedTranscriptAccessPolicy', () => {
    it('reads a transcript whose owner is in the transcripts.read scope', async () => {
        const { policy, resolve } = policyWith({ 'transcripts.read': ids('boss', 'sub') });

        expect(await policy.canRead('boss', transcriptOf('sub'))).toBe(true);
        expect(await policy.canRead('boss', transcriptOf('stranger'))).toBe(false);
        expect(resolve).toHaveBeenCalledWith('boss', 'transcripts.read');
    });

    it('reads everything with the all scope', async () => {
        const { policy } = policyWith({ 'transcripts.read': all });

        expect(await policy.canRead('admin', transcriptOf('anyone'))).toBe(true);
    });

    it('denies everything without the permission (empty scope)', async () => {
        const { policy } = policyWith({});

        expect(await policy.canRead('u', transcriptOf('u'))).toBe(false);
        expect(await policy.canUpdate('u', transcriptOf('u'))).toBe(false);
    });

    it('checks update against transcripts.update, independent of read', async () => {
        const { policy, resolve } = policyWith({
            'transcripts.read': ids('boss', 'sub'),
            'transcripts.update': ids('boss'),
        });

        expect(await policy.canUpdate('boss', transcriptOf('sub'))).toBe(false);
        expect(await policy.canUpdate('boss', transcriptOf('boss'))).toBe(true);
        expect(resolve).toHaveBeenCalledWith('boss', 'transcripts.update');
    });

    it('returns the transcripts.read scope as the read scope', async () => {
        const scope = ids('u');
        const { policy } = policyWith({ 'transcripts.read': scope });

        expect(await policy.readScope('u')).toBe(scope);
    });
});
