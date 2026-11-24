import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { WorkspaceError } from '../domain/errors';
import { assertZipWithinLimits } from './zip-guard';

async function zipOf(files: Record<string, string>): Promise<Buffer> {
    const zip = new JSZip();
    for (const [name, content] of Object.entries(files)) zip.file(name, content);
    return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

const limits = { maxTotalBytes: 1000, maxEntryBytes: 600, maxEntries: 3 };

describe('assertZipWithinLimits', () => {
    it('accepts a small archive', async () => {
        const data = await zipOf({ 'a.xml': '<a/>', 'b.xml': '<b/>' });

        expect(() => {
            assertZipWithinLimits(data, limits);
        }).not.toThrow();
    });

    it('rejects a highly compressible entry over the per-entry limit before unpacking', async () => {
        const data = await zipOf({ 'sheet1.xml': 'x'.repeat(700) });

        expect(data.length).toBeLessThan(200);
        expect(() => {
            assertZipWithinLimits(data, limits);
        }).toThrow(WorkspaceError);
    });

    it('rejects when the total exceeds the limit', async () => {
        const data = await zipOf({ a: 'x'.repeat(500), b: 'y'.repeat(500), c: 'z'.repeat(500) });

        expect(() => {
            assertZipWithinLimits(data, limits);
        }).toThrow(/слишком велик/);
    });

    it('rejects too many entries', async () => {
        const data = await zipOf({ a: '1', b: '2', c: '3', d: '4' });

        expect(() => {
            assertZipWithinLimits(data, limits);
        }).toThrow(WorkspaceError);
    });

    it('reports a non-zip buffer as corrupted', () => {
        expect(() => {
            assertZipWithinLimits(Buffer.from('PK not a real archive at all'));
        }).toThrow('Файл повреждён');
    });
});
