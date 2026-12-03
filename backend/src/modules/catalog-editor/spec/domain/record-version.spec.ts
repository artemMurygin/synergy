import { describe, expect, it } from 'vitest';
import { unmarkedEntity } from '../../domain/entity-mark';
import { CatalogEditValidationError } from '../../domain/errors';
import { RecordVersion } from '../../domain/record-version';

describe('RecordVersion', () => {
    it.each([1, 2, 100])('принимает %s', (n) => {
        expect(RecordVersion.of(n).value).toBe(n);
    });

    it.each([0, -1, 1.5, NaN])('отклоняет %s', (n) => {
        expect(() => RecordVersion.of(n)).toThrow(CatalogEditValidationError);
    });

    it('сравнивает и увеличивает', () => {
        expect(RecordVersion.of(2).equals(RecordVersion.of(2))).toBe(true);
        expect(RecordVersion.of(2).equals(RecordVersion.of(3))).toBe(false);
        expect(RecordVersion.of(3).compareTo(RecordVersion.of(2))).toBeGreaterThan(0);
        expect(RecordVersion.of(1).next().value).toBe(2);
    });

    it('сущность без отметки имеет версию 1', () => {
        const mark = unmarkedEntity('program', 'ПРГ-0001');
        expect(mark.version.value).toBe(1);
        expect(mark.updatedAt).toBeNull();
        expect(mark.isDeleted).toBe(false);
    });
});
