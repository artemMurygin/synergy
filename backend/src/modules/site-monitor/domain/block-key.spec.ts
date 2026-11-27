import { describe, expect, it } from 'vitest';
import { BlockKey, InvalidBlockKeyError } from './block-key';

describe('BlockKey', () => {
    it('parses kind and index', () => {
        const key = BlockKey.parse('added:12');
        expect(key.kind).toBe('added');
        expect(key.index).toBe(12);
        expect(key.value).toBe('added:12');
    });

    it('creates from kind and index', () => {
        expect(BlockKey.create('removed', 0).value).toBe('removed:0');
    });

    it.each([
        'changed',
        'changed:',
        'changed:-1',
        'changed:01',
        'other:1',
        'changed:1:2',
        '../x:1',
        'changed:1.5',
    ])('rejects %s', (raw) => {
        expect(() => BlockKey.parse(raw)).toThrow(InvalidBlockKeyError);
    });

    it('rejects a negative index on create', () => {
        expect(() => BlockKey.create('changed', -1)).toThrow(InvalidBlockKeyError);
    });
});
