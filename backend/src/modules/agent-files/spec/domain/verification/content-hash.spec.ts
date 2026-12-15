import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { ContentHash } from '../../../domain/verification/content-hash';

describe('ContentHash', () => {
    it('SHA-256 hex содержимого', () => {
        const buf = Buffer.from('привет');
        expect(ContentHash.of(buf).value).toBe(createHash('sha256').update(buf).digest('hex'));
    });

    it('сравнивается по значению', () => {
        const a = ContentHash.of(Buffer.from('x'));
        expect(a.equals(ContentHash.of(Buffer.from('x')))).toBe(true);
        expect(a.equals(ContentHash.of(Buffer.from('y')))).toBe(false);
    });
});
