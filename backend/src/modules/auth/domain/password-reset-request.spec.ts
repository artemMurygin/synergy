import { describe, expect, it } from 'vitest';
import { PasswordResetComment } from './password-reset-comment';
import { PasswordResetRequest } from './password-reset-request';
import { PasswordResetRequestClosedError } from './errors';

const t0 = new Date('2026-01-01T00:00:00Z');
const t1 = new Date('2026-01-02T00:00:00Z');
const t2 = new Date('2026-01-03T00:00:00Z');
const comment = (raw: string): PasswordResetComment => {
    const value = PasswordResetComment.fromOptional(raw);
    if (!value) throw new Error('empty');
    return value;
};

const fresh = (c: PasswordResetComment | null = comment('первый')): PasswordResetRequest =>
    PasswordResetRequest.open({ id: 'r1', userId: 'u1', comment: c, now: t0 });

describe('PasswordResetRequest', () => {
    it('opens with status open and equal timestamps', () => {
        const r = fresh();
        expect(r.id).toBe('r1');
        expect(r.userId).toBe('u1');
        expect(r.status).toBe('open');
        expect(r.comment?.value).toBe('первый');
        expect(r.createdAt).toEqual(t0);
        expect(r.lastRequestedAt).toEqual(t0);
        expect(r.closedAt).toBeNull();
        expect(r.closedBy).toBeNull();
    });

    it('restore keeps the props', () => {
        const r = PasswordResetRequest.restore({
            id: 'r2',
            userId: 'u2',
            status: 'completed',
            comment: null,
            createdAt: t0,
            lastRequestedAt: t1,
            closedAt: t2,
            closedBy: 'admin',
        });
        expect(r.status).toBe('completed');
        expect(r.closedBy).toBe('admin');
        expect(r.lastRequestedAt).toEqual(t1);
    });

    it('touch updates lastRequestedAt and replaces the comment', () => {
        const r = fresh();
        r.touch(comment('второй'), t1);
        expect(r.lastRequestedAt).toEqual(t1);
        expect(r.createdAt).toEqual(t0);
        expect(r.comment?.value).toBe('второй');
        expect(r.status).toBe('open');
    });

    it('touch without a comment keeps the previous one', () => {
        const r = fresh();
        r.touch(null, t1);
        expect(r.comment?.value).toBe('первый');
        expect(r.lastRequestedAt).toEqual(t1);
    });

    it('complete closes with the admin', () => {
        const r = fresh();
        r.complete('admin', t1);
        expect(r.status).toBe('completed');
        expect(r.closedAt).toEqual(t1);
        expect(r.closedBy).toBe('admin');
    });

    it('reject closes with the admin', () => {
        const r = fresh();
        r.reject('admin', t1);
        expect(r.status).toBe('rejected');
        expect(r.closedAt).toEqual(t1);
        expect(r.closedBy).toBe('admin');
    });

    it('cancel closes without an admin', () => {
        const r = fresh();
        r.cancel(t1);
        expect(r.status).toBe('cancelled');
        expect(r.closedAt).toEqual(t1);
        expect(r.closedBy).toBeNull();
    });

    it.each([
        [
            'complete',
            (r: PasswordResetRequest) => {
                r.complete('other', t2);
            },
        ],
        [
            'reject',
            (r: PasswordResetRequest) => {
                r.reject('other', t2);
            },
        ],
        [
            'cancel',
            (r: PasswordResetRequest) => {
                r.cancel(t2);
            },
        ],
        [
            'touch',
            (r: PasswordResetRequest) => {
                r.touch(comment('новый'), t2);
            },
        ],
    ])('%s on a closed request throws and keeps the state', (_name, act) => {
        const r = fresh();
        r.reject('admin', t1);
        expect(() => {
            act(r);
        }).toThrow(PasswordResetRequestClosedError);
        expect(r.status).toBe('rejected');
        expect(r.closedAt).toEqual(t1);
        expect(r.closedBy).toBe('admin');
        expect(r.lastRequestedAt).toEqual(t0);
        expect(r.comment?.value).toBe('первый');
    });
});
