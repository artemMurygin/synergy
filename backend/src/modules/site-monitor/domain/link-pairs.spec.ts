import { describe, expect, it } from 'vitest';
import { LinkPairs } from './link-pairs';

describe('LinkPairs', () => {
    it('pairs links with the same text and different addresses', () => {
        const result = LinkPairs.from({
            removed: [{ text: 'Подробнее', href: '/a' }],
            added: [{ text: 'Подробнее', href: '/b' }],
        });
        expect(result.pairs).toEqual([{ text: 'Подробнее', old: '/a', new: '/b' }]);
        expect(result.removed).toEqual([]);
        expect(result.added).toEqual([]);
    });

    it('keeps unmatched links in removed and added', () => {
        const result = LinkPairs.from({
            removed: [
                { text: 'Подробнее', href: '/a' },
                { text: 'Старая', href: '/old' },
            ],
            added: [
                { text: 'Подробнее', href: '/b' },
                { text: 'Новая', href: '/new' },
            ],
        });
        expect(result.pairs).toHaveLength(1);
        expect(result.removed).toEqual([{ text: 'Старая', href: '/old' }]);
        expect(result.added).toEqual([{ text: 'Новая', href: '/new' }]);
    });

    it('pairs duplicates one to one in order, leaving the surplus', () => {
        const result = LinkPairs.from({
            removed: [
                { text: 'Ещё', href: '/1' },
                { text: 'Ещё', href: '/2' },
            ],
            added: [{ text: 'Ещё', href: '/3' }],
        });
        expect(result.pairs).toEqual([{ text: 'Ещё', old: '/1', new: '/3' }]);
        expect(result.removed).toEqual([{ text: 'Ещё', href: '/2' }]);
        expect(result.added).toEqual([]);
    });

    it('does not pair links with the same address', () => {
        const result = LinkPairs.from({
            removed: [{ text: 'Ещё', href: '/same' }],
            added: [{ text: 'Ещё', href: '/same' }],
        });
        expect(result.pairs).toEqual([]);
        expect(result.removed).toHaveLength(1);
        expect(result.added).toHaveLength(1);
    });

    it('handles empty input', () => {
        const result = LinkPairs.from({ removed: [], added: [] });
        expect(result).toEqual({ pairs: [], removed: [], added: [] });
    });
});
