import { describe, expect, it } from 'vitest';
import { PasswordResetRequestedEvent } from '../../auth/contracts/password-reset-requested.event';
import { PasswordResetRequestedRule } from './password-reset-requested.rule';

const metadata = { timestamp: 1_700_000_000_000, correlationId: 'corr-1', userId: 'u' };

function requested(userId = 'anna-id'): PasswordResetRequestedEvent {
    return new PasswordResetRequestedEvent({
        aggregateId: 'req-1',
        requestId: 'req-1',
        userId,
        requestedAt: '2026-03-01T12:00:00.000Z',
        metadata,
    });
}

describe('PasswordResetRequestedRule', () => {
    const rule = new PasswordResetRequestedRule();
    const employee = { fullName: 'Анна Иванова', login: 'anna' };

    it('notifies every administrator with the full name and the login', () => {
        const drafts = rule.apply(requested(), employee, ['admin-1', 'admin-2']);

        expect(drafts.map((d) => d.recipientId)).toEqual(['admin-1', 'admin-2']);
        expect(drafts[0].type).toBe('password-reset.requested');
        expect(drafts[0].content.title).toBe('Запрос на сброс пароля');
        expect(drafts[0].content.body).toBe(
            'Анна Иванова (anna) просит сбросить пароль. Откройте карточку сотрудника в портале',
        );
        expect(drafts[0].target.type).toBe('employee');
        expect(drafts[0].target.id).toBe('anna-id');
        expect(drafts[0].actorId).toBe('anna-id');
    });

    it('excludes the employee when they are an administrator', () => {
        const drafts = rule.apply(requested(), employee, ['admin-1', 'anna-id']);

        expect(drafts.map((d) => d.recipientId)).toEqual(['admin-1']);
    });

    it('returns nothing when the employee is the only administrator', () => {
        expect(rule.apply(requested(), employee, ['anna-id'])).toEqual([]);
    });
});
