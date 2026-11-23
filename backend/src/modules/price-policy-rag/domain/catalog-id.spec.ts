import { describe, expect, it } from 'vitest';
import { CatalogIdFormatError, parseCatalogId } from './catalog-id';

describe('parseCatalogId', () => {
    it('ПРГ-NNNN - программа', () => {
        expect(parseCatalogId('ПРГ-0042')).toEqual({ entity: 'program', sourceId: 'ПРГ-0042' });
    });

    it('КРС-NNNN - курс', () => {
        expect(parseCatalogId('КРС-0007')).toEqual({ entity: 'course', sourceId: 'КРС-0007' });
    });

    it('обрезает пробелы по краям', () => {
        expect(parseCatalogId(' ПРГ-0001 ').sourceId).toBe('ПРГ-0001');
    });

    it.each(['ABC-0001', 'ПРГ-12', 'ПРГ0001', '', 'ПРГ-00a1', 'СПР-0001'])(
        '%j - ошибка с подсказкой формата',
        (raw) => {
            expect(() => parseCatalogId(raw)).toThrow(CatalogIdFormatError);
            expect(() => parseCatalogId(raw)).toThrow(/ПРГ-NNNN.*КРС-NNNN/);
        },
    );
});
