import { describe, expect, it, vi } from 'vitest';
import { EmployeeNotFoundError } from '../../../auth/domain/errors';
import { AuthEmployeeEmailAdapter } from '../../infrastructure/auth-employee-email.adapter';

function adapter(execute: ReturnType<typeof vi.fn>): AuthEmployeeEmailAdapter {
    return new AuthEmployeeEmailAdapter({ execute } as never);
}

describe('AuthEmployeeEmailAdapter.findEmail', () => {
    it('returns the employee email', async () => {
        const execute = vi.fn().mockResolvedValue({ id: 'u1', email: 'a@corp.ru' });

        expect(await adapter(execute).findEmail('u1')).toBe('a@corp.ru');
        expect(execute).toHaveBeenCalledWith('u1');
    });

    it('returns null when the employee has no email', async () => {
        const execute = vi.fn().mockResolvedValue({ id: 'u1', email: null });

        expect(await adapter(execute).findEmail('u1')).toBeNull();
    });

    it('returns null when the employee is not found', async () => {
        const execute = vi.fn().mockRejectedValue(new EmployeeNotFoundError());

        expect(await adapter(execute).findEmail('u1')).toBeNull();
    });

    it('propagates other errors', async () => {
        const execute = vi.fn().mockRejectedValue(new Error('db down'));

        await expect(adapter(execute).findEmail('u1')).rejects.toThrow('db down');
    });
});
