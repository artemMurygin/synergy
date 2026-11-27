import { testSettings } from '../../application/test-doubles';
import { Readable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { FileTooLargeError } from '../../../files/domain/errors';
import { InMemoryObjectStorage } from '../../../files/application/test-doubles';
import { S3ShotStorage } from './s3-shot-storage';

const MB = 1024 * 1024;

function setup(): { storage: S3ShotStorage; objects: InMemoryObjectStorage } {
    const objects = new InMemoryObjectStorage();
    return { storage: new S3ShotStorage(objects, testSettings), objects };
}

async function read(stream: Readable): Promise<Buffer> {
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(Buffer.from(chunk as Uint8Array));
    return Buffer.concat(chunks);
}

describe('S3ShotStorage', () => {
    it('puts a PNG with the 5 MB limit and returns its size', async () => {
        const { storage, objects } = setup();
        const result = await storage.put(
            'site-monitor/r1/c/changed:0-new.png',
            Readable.from([Buffer.from('abc')]),
        );
        expect(result).toEqual({ sizeBytes: 3 });
        expect(objects.put).toHaveBeenCalledWith(expect.anything(), {
            key: 'site-monitor/r1/c/changed:0-new.png',
            contentType: 'image/png',
            maxBytes: 5 * MB,
        });
    });

    it('rejects a body over 5 MB and leaves no object', async () => {
        const { storage, objects } = setup();
        await expect(
            storage.put('site-monitor/r1/big.png', Readable.from([Buffer.alloc(5 * MB + 1)])),
        ).rejects.toBeInstanceOf(FileTooLargeError);
        expect(objects.objects.size).toBe(0);
    });

    it('gets the stored content and null for a missing key', async () => {
        const { storage } = setup();
        await storage.put('site-monitor/r1/a.png', Readable.from([Buffer.from('png')]));
        const stream = await storage.get('site-monitor/r1/a.png');
        if (stream === null) throw new Error('object is missing');
        expect((await read(stream)).toString()).toBe('png');
        expect(await storage.get('site-monitor/r1/none.png')).toBeNull();
    });

    it('deletes only the objects of the run prefix', async () => {
        const { storage, objects } = setup();
        await storage.put('site-monitor/r1/a.png', Readable.from([Buffer.from('1')]));
        await storage.put('site-monitor/r1/b/c.png', Readable.from([Buffer.from('2')]));
        await storage.put('site-monitor/r10/a.png', Readable.from([Buffer.from('3')]));
        await storage.deleteRunPrefix('r1');
        expect([...objects.objects.keys()]).toEqual(['site-monitor/r10/a.png']);
    });
});
