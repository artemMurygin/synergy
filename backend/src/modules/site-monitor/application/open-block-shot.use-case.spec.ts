import { type Readable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { ShotNotFoundError } from '../domain/errors';
import { ShotUrlSignerPort, type ShotTokenClaims } from '../domain/ports/shot-url-signer.port';
import { OpenBlockShotUseCase } from './open-block-shot.use-case';
import { SiteMonitorReportQueryPort } from './ports/site-monitor-report-query.port';
import type { PublishedShotView } from './views/site-monitor-report.views';
import { InMemoryShotStorage } from './test-doubles';

const CLAIMS: ShotTokenClaims = { cardRowId: 'row-1', blockKey: 'changed:0', side: 'old' };

class Signer extends ShotUrlSignerPort {
    sign(): string {
        return 'unused';
    }
    verify(token: string): ShotTokenClaims | null {
        return token === 'good' ? CLAIMS : null;
    }
}

class Query extends SiteMonitorReportQueryPort {
    searchChangesInPeriod(): never {
        throw new Error('not used');
    }
    pageHistory(): never {
        throw new Error('not used');
    }
    shot: PublishedShotView | null = { objectKey: 'site-monitor/r/c/changed:0-old.png' };
    asked: unknown[] = [];
    findPublishedShot = async (
        cardRowId: string,
        blockKey: string,
        side: string,
    ): Promise<PublishedShotView | null> => {
        this.asked = [cardRowId, blockKey, side];
        return Promise.resolve(this.shot);
    };
    listRuns = (): Promise<never> => Promise.reject(new Error('unused'));
    findPublishedRun = (): Promise<never> => Promise.reject(new Error('unused'));
    overview = (): Promise<never> => Promise.reject(new Error('unused'));
    listCards = (): Promise<never> => Promise.reject(new Error('unused'));
    getCard = (): Promise<never> => Promise.reject(new Error('unused'));
    listAddedPages = (): Promise<never> => Promise.reject(new Error('unused'));
    listRemovedPages = (): Promise<never> => Promise.reject(new Error('unused'));
    reliability = (): Promise<never> => Promise.reject(new Error('unused'));
}

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
function setup() {
    const query = new Query();
    const storage = new InMemoryShotStorage();
    storage.objects.set('site-monitor/r/c/changed:0-old.png', Buffer.from('PNGDATA'));
    return { query, storage, useCase: new OpenBlockShotUseCase(new Signer(), query, storage) };
}

async function read(stream: Readable): Promise<string> {
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(Buffer.from(chunk as Uint8Array));
    return Buffer.concat(chunks).toString();
}

describe('OpenBlockShotUseCase', () => {
    it('streams the stored image for a valid token', async () => {
        const { query, useCase } = setup();
        const result = await useCase.execute({ token: 'good' });
        expect(await read(result.stream)).toBe('PNGDATA');
        expect(query.asked).toEqual(['row-1', 'changed:0', 'old']);
    });

    it('throws ShotNotFoundError for a forged or expired token', async () => {
        const { query, useCase } = setup();
        await expect(useCase.execute({ token: 'bad' })).rejects.toBeInstanceOf(ShotNotFoundError);
        expect(query.asked).toEqual([]);
    });

    it('throws ShotNotFoundError when the run is not published any more', async () => {
        const { query, useCase } = setup();
        query.shot = null;
        await expect(useCase.execute({ token: 'good' })).rejects.toBeInstanceOf(ShotNotFoundError);
    });

    it('throws ShotNotFoundError for an expired (purged) shot', async () => {
        const { query, useCase } = setup();
        query.shot = { objectKey: null };
        await expect(useCase.execute({ token: 'good' })).rejects.toBeInstanceOf(ShotNotFoundError);
    });

    it('throws ShotNotFoundError when the object is missing in storage', async () => {
        const { storage, useCase } = setup();
        storage.objects.clear();
        await expect(useCase.execute({ token: 'good' })).rejects.toBeInstanceOf(ShotNotFoundError);
    });
});
