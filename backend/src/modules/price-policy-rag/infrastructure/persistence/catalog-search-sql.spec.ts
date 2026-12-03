import { describe, expect, it } from 'vitest';
import { catalogDictionariesFromSeed } from '../../domain/catalog-dictionaries';
import { formatCodes } from './catalog-search-sql';

describe('formatCodes', () => {
    const groups = catalogDictionariesFromSeed().formatGroups;

    it('объединяет коды выбранных групп без повторов', () => {
        const codes = formatCodes(['offline', 'evening_weekend'], groups);
        expect(codes).toContain('pko');
        expect(codes.filter((code) => code === 'pvo_full')).toHaveLength(1);
    });

    it('берёт состав групп из formatGroups', () => {
        const custom = { ...groups, distance: ['custom_format'] };
        expect(formatCodes(['distance'], custom)).toEqual(['custom_format']);
    });
});
