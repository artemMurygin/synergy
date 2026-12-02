import { describe, expect, it } from 'vitest';
import { userSearchWords } from './user-search-words';

describe('userSearchWords', () => {
    it('splits the query by any whitespace', () => {
        expect(userSearchWords('  Мурыгин \t Артем ')).toEqual(['Мурыгин', 'Артем']);
    });

    it('replaces «ё» with «е», the decomposed form too', () => {
        expect(userSearchWords('Артём Ёлкин')).toEqual(['Артем', 'Елкин']);
        expect(userSearchWords('Артём'.normalize('NFD'))).toEqual(['Артем']);
    });

    it('returns no words for a blank query', () => {
        expect(userSearchWords('   ')).toEqual([]);
    });
});
