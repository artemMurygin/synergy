import { CatalogEditValidationError } from './errors';

/** Версия сущности редактора: целое >= 1. Нет отметки в БД = версия 1. */
export class RecordVersion {
    private constructor(readonly value: number) {}

    static of(value: number): RecordVersion {
        if (!Number.isInteger(value) || value < 1) {
            throw new CatalogEditValidationError({ version: 'версия: целое число не меньше 1' });
        }
        return new RecordVersion(value);
    }

    static initial(): RecordVersion {
        return new RecordVersion(1);
    }

    next(): RecordVersion {
        return new RecordVersion(this.value + 1);
    }

    equals(other: RecordVersion): boolean {
        return this.value === other.value;
    }

    compareTo(other: RecordVersion): number {
        return this.value - other.value;
    }
}
