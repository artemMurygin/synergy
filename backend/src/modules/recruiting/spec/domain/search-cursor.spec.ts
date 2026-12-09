import { describe, expect, it } from 'vitest';
import { SearchCursor } from '../../domain/search-cursor';

describe('SearchCursor', () => {
    it('starts at page 0 with perPage 100', () => {
        const cursor = SearchCursor.start();
        expect(cursor.nextPage).toBe(0);
        expect(cursor.perPage).toBe(100);
        expect(cursor.isExhausted).toBe(false);
    });

    it('is not exhausted at depth 1900, exhausted at 2000', () => {
        expect(SearchCursor.restore(19).isExhausted).toBe(false);
        expect(SearchCursor.restore(20).isExhausted).toBe(true);
    });

    it('is exhausted after an empty page', () => {
        expect(SearchCursor.start().advance(true).isExhausted).toBe(true);
        expect(SearchCursor.start().advance(false).nextPage).toBe(1);
    });
});
