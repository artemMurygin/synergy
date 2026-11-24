import { describe, expect, it } from 'vitest';
import { InvalidRoleNameError, MAX_ROLE_NAME_LENGTH, RoleName } from './role-name';

describe('RoleName', () => {
    it('trims', () => {
        expect(RoleName.of('  Руководитель отдела ').value).toBe('Руководитель отдела');
    });

    it('rejects an empty name', () => {
        expect(() => RoleName.of('')).toThrow(InvalidRoleNameError);
        expect(() => RoleName.of('   ')).toThrow(InvalidRoleNameError);
    });

    it('limits the length to 100 characters', () => {
        expect(MAX_ROLE_NAME_LENGTH).toBe(100);
        const max = 'а'.repeat(100);
        expect(RoleName.of(max).value).toBe(max);
        expect(() => RoleName.of(`${max}а`)).toThrow(InvalidRoleNameError);
    });

    it('builds the comparison key by trim and lower case', () => {
        expect(RoleName.of(' Руководитель Отдела ').key).toBe('руководитель отдела');
    });

    it('treats names with the same key as equal', () => {
        expect(RoleName.of('Руководитель отдела').equals(RoleName.of('руководитель отдела '))).toBe(
            true,
        );
        expect(RoleName.of('A').equals(RoleName.of('B'))).toBe(false);
    });
});
