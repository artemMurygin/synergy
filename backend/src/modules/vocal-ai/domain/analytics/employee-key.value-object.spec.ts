import { describe, expect, it } from 'vitest';
import { ArgumentInvalidError, ArgumentNotProvidedError } from '../../../../shared/errors';
import { EmployeeKey } from './employee-key.value-object';

describe('EmployeeKey', () => {
    it('uses lower-cased managerExternalId when present', () => {
        expect(EmployeeKey.fromCall('Ivan.Test@Example.com', 'Иванов Иван').value).toBe(
            'ivan.test@example.com',
        );
    });

    it('falls back to name:<lower-cased fio, ё->е> without managerExternalId', () => {
        expect(EmployeeKey.fromCall(null, 'Фёдоров ПЁТР').value).toBe('name:федоров петр');
        expect(EmployeeKey.fromCall('  ', 'Тестов Тест').value).toBe('name:тестов тест');
    });

    it('rejects when both values are empty', () => {
        expect(() => EmployeeKey.fromCall(null, null)).toThrow(ArgumentInvalidError);
        expect(() => EmployeeKey.fromCall('', '  ')).toThrow(ArgumentInvalidError);
    });

    it('rejects an empty raw value', () => {
        expect(() => new EmployeeKey('')).toThrow(ArgumentNotProvidedError);
    });

    it('equals by value', () => {
        const a = EmployeeKey.fromCall('A@x.test', null);
        const b = EmployeeKey.fromCall('a@X.test', 'Другой');
        expect(a.equals(b)).toBe(true);
        expect(a.equals(EmployeeKey.fromCall(null, 'Тест'))).toBe(false);
    });
});
