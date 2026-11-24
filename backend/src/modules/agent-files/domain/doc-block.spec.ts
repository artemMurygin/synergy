import { describe, expect, it } from 'vitest';
import { ChunkRequest, DEFAULT_CHUNK_LENGTH, MAX_CHUNK_LENGTH } from './chunk';
import { DocBlock, MAX_TABLE_COLUMNS, MAX_TABLE_ROWS } from './doc-block';
import { WorkspaceError } from './errors';
import { ImageDescription } from './image-description';

describe('DocBlock.of', () => {
    it('builds headings of levels 1-3', () => {
        for (const level of [1, 2, 3] as const) {
            expect(DocBlock.of({ type: 'heading', level, text: 'T' })).toEqual({
                type: 'heading',
                level,
                text: 'T',
            });
        }
    });

    it.each([0, 4, 1.5])('rejects heading level %s', (level) => {
        expect(() => DocBlock.of({ type: 'heading', level, text: 'T' })).toThrow(WorkspaceError);
    });

    it('rejects an empty heading', () => {
        expect(() => DocBlock.of({ type: 'heading', level: 1, text: '  ' })).toThrow(
            WorkspaceError,
        );
    });

    it('builds a paragraph from runs', () => {
        const block = DocBlock.of({
            type: 'paragraph',
            runs: [{ text: 'a', bold: true }, { text: 'b' }],
        });

        expect(block).toEqual({
            type: 'paragraph',
            runs: [
                { text: 'a', bold: true, italic: false },
                { text: 'b', bold: false, italic: false },
            ],
        });
    });

    it('rejects no runs and empty run text', () => {
        expect(() => DocBlock.of({ type: 'paragraph', runs: [] })).toThrow(WorkspaceError);
        expect(() => DocBlock.of({ type: 'paragraph', runs: [{ text: '' }] })).toThrow(
            WorkspaceError,
        );
    });

    it('keeps text starting with = as plain text', () => {
        const block = DocBlock.of({ type: 'paragraph', runs: [{ text: '=1+1' }] });

        expect(block.type === 'paragraph' && block.runs[0]?.text).toBe('=1+1');
    });

    it('builds lists and rejects empty ones', () => {
        const block = DocBlock.of({ type: 'list', ordered: true, items: ['a', 'b'] });

        expect(block).toEqual({ type: 'list', ordered: true, items: ['a', 'b'] });
        expect(() => DocBlock.of({ type: 'list', items: [] })).toThrow(WorkspaceError);
        expect(() => DocBlock.of({ type: 'list', items: [' '] })).toThrow(WorkspaceError);
    });

    it('builds tables and checks sizes', () => {
        const block = DocBlock.of({ type: 'table', header: ['a', 'b'], rows: [['1', '2']] });

        expect(block).toEqual({ type: 'table', header: ['a', 'b'], rows: [['1', '2']] });
        expect(() => DocBlock.of({ type: 'table', header: [], rows: [] })).toThrow(WorkspaceError);
        expect(() => DocBlock.of({ type: 'table', header: ['a'], rows: [['1', '2']] })).toThrow(
            WorkspaceError,
        );
        expect(() =>
            DocBlock.of({
                type: 'table',
                header: ['a'],
                rows: Array.from({ length: MAX_TABLE_ROWS + 1 }, () => ['x']),
            }),
        ).toThrow(WorkspaceError);
        expect(() =>
            DocBlock.of({
                type: 'table',
                header: Array.from({ length: MAX_TABLE_COLUMNS + 1 }, () => 'h'),
                rows: [],
            }),
        ).toThrow(WorkspaceError);
    });

    it('rejects an unknown block type', () => {
        expect(() => DocBlock.of({ type: 'script' } as never)).toThrow(WorkspaceError);
    });
});

describe('ChunkRequest', () => {
    it('uses defaults', () => {
        const request = ChunkRequest.of({});

        expect(request.offset).toBe(0);
        expect(request.length).toBe(DEFAULT_CHUNK_LENGTH);
    });

    it('clamps the length to the maximum', () => {
        expect(ChunkRequest.of({ length: MAX_CHUNK_LENGTH * 10 }).length).toBe(MAX_CHUNK_LENGTH);
    });

    it.each([{ offset: -1 }, { offset: 1.5 }, { length: 0 }, { length: -5 }])(
        'rejects %j',
        (input) => {
            expect(() => ChunkRequest.of(input)).toThrow(WorkspaceError);
        },
    );

    it('slices text and reports nextOffset', () => {
        const chunk = ChunkRequest.of({ offset: 2, length: 3 }).slice('0123456789');

        expect(chunk).toEqual({ text: '234', nextOffset: 5 });
    });

    it('omits nextOffset at the end', () => {
        expect(ChunkRequest.of({ offset: 5, length: 100 }).slice('0123456789')).toEqual({
            text: '56789',
        });
        expect(ChunkRequest.of({ offset: 50 }).slice('abc')).toEqual({ text: '' });
    });
});

describe('ImageDescription', () => {
    it('trims text', () => {
        expect(ImageDescription.of('  a cat  ').text).toBe('a cat');
    });

    it('rejects empty text', () => {
        expect(() => ImageDescription.of('   ')).toThrow(WorkspaceError);
    });
});
