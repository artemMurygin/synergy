import { ValueObject } from '../../../../shared/ddd';
import { ArgumentInvalidError } from '../../../../shared/errors';

/** Ключ, не совпадающий ни с одним сотрудником: пустое пересечение условий (без NUL: PostgreSQL его не принимает). */
export const NO_MATCH_EMPLOYEE_KEY = 'name:\u0001no-match';

/** Единый ключ сотрудника: managerExternalId (lower-case) или `name:<фио lower, ё->е>`. */
export class EmployeeKey extends ValueObject<string> {
    constructor(value: string) {
        super({ value });
        Object.freeze(this);
    }

    static fromCall(
        managerExternalId: string | null | undefined,
        manager: string | null | undefined,
    ): EmployeeKey {
        const external = managerExternalId?.trim().toLowerCase();
        if (external !== undefined && external !== '') {
            return new EmployeeKey(external);
        }
        const name = manager?.trim().toLowerCase().replaceAll('ё', 'е');
        if (name !== undefined && name !== '') {
            return new EmployeeKey(`name:${name}`);
        }
        throw new ArgumentInvalidError('Employee key needs managerExternalId or manager name');
    }

    get value(): string {
        return this.props.value;
    }

    protected validate({ value }: { value: string }): void {
        if (value.trim() === '') {
            throw new ArgumentInvalidError('Employee key must not be blank');
        }
    }
}
