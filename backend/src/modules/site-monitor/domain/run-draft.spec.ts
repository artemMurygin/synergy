import { describe, expect, it } from 'vitest';
import { BlockKey } from './block-key';
import { CardKey } from './card-key';
import { type ChangeBlock, ChangeCard } from './change-card';
import { ChangeTag } from './change-tag';
import { InvalidMonitorReportError } from './errors';
import { RunDraft } from './run-draft';

function block(key: string, kind: 'changed' | 'added' | 'removed' = 'changed'): ChangeBlock {
    return {
        key: BlockKey.parse(key),
        kind,
        title: 't',
        heading: 'h',
        label: 'l',
        textDiff: null,
        lines: 1,
        preview: null,
        textLines: null,
        links: null,
        images: null,
    };
}

function card(key: string, blocks: ChangeBlock[] = []): ChangeCard {
    return ChangeCard.create({
        key: CardKey.parse(key),
        position: 0,
        tag: ChangeTag.parse('изменён текст'),
        title: 'Карточка',
        pages: [{ url: 'https://synergy.ru/about', title: 'О нас', path: '/about' }],
        section: '/about',
        summary: null,
        summarySource: 'none',
        changesCount: 1,
        meta: [],
        outside: null,
        searchText: '',
        blocks,
    });
}

describe('ChangeCard', () => {
    it('rejects duplicate block keys inside a card', () => {
        expect(() => card('a'.repeat(64), [block('changed:0'), block('changed:0')])).toThrow(
            InvalidMonitorReportError,
        );
    });

    it('allows same block key in different cards', () => {
        expect(() =>
            RunDraft.create({
                cards: [
                    card('a'.repeat(64), [block('changed:0')]),
                    card('b'.repeat(64), [block('changed:0')]),
                ],
                pagesAdded: [],
                pagesRemoved: [],
                reliabilityPages: [],
            }),
        ).not.toThrow();
    });
});

describe('RunDraft', () => {
    it('rejects duplicate card keys in a run', () => {
        expect(() =>
            RunDraft.create({
                cards: [card('a'.repeat(64)), card('a'.repeat(64))],
                pagesAdded: [],
                pagesRemoved: [],
                reliabilityPages: [],
            }),
        ).toThrow(InvalidMonitorReportError);
    });

    it('keeps the content it was created from', () => {
        const draft = RunDraft.create({
            cards: [card('a'.repeat(64))],
            pagesAdded: [],
            pagesRemoved: [],
            reliabilityPages: [],
        });
        expect(draft.cards).toHaveLength(1);
    });
});
