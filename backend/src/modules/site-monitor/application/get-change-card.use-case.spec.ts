import { describe, expect, it } from 'vitest';
import { CardNotFoundError, RunNotFoundError } from '../domain/errors';
import { Clock } from '../domain/ports/clock.port';
import { SiteMonitorAccessPort } from '../domain/ports/site-monitor-access.port';
import { ShotUrlSignerPort, type ShotTokenClaims } from '../domain/ports/shot-url-signer.port';
import { SiteMonitorAccessDeniedError } from './errors';
import { GetChangeCardUseCase } from './get-change-card.use-case';
import { SiteMonitorReportQueryPort } from './ports/site-monitor-report-query.port';
import type {
    BlockView,
    CardDetailView,
    PublishedRunView,
} from './views/site-monitor-report.views';
import { NOW, testSettings } from './test-doubles';

class Access extends SiteMonitorAccessPort {
    allowed = true;
    async canRead(): Promise<boolean> {
        return Promise.resolve(this.allowed);
    }
}

class FakeSigner extends ShotUrlSignerPort {
    signed: { claims: ShotTokenClaims; expiresAt: Date }[] = [];
    sign(claims: ShotTokenClaims, expiresAt: Date): string {
        this.signed.push({ claims, expiresAt });
        return `tok-${claims.blockKey.replace(':', '_')}-${claims.side}`;
    }
    verify(): ShotTokenClaims | null {
        return null;
    }
}

class Clk extends Clock {
    now(): Date {
        return NOW;
    }
}

const RUN: PublishedRunView = {
    runId: 'run-1',
    date: '2026-11-26',
    oldDate: null,
    pagesChecked: 1,
    publishedAt: NOW,
};

function block(partial: Partial<BlockView> & Pick<BlockView, 'key' | 'kind'>): BlockView {
    return {
        title: 't',
        heading: null,
        label: null,
        text: null,
        lines: null,
        preview: null,
        textLines: null,
        links: null,
        images: null,
        shots: { old: null, new: null },
        ...partial,
    };
}

function card(blocks: BlockView[]): CardDetailView {
    return {
        id: 'card-key',
        rowId: 'row-9',
        title: 'Card',
        url: 'https://x/a',
        pagesCount: 1,
        section: '/a',
        tag: 'новый контент',
        summary: null,
        summarySource: 'none',
        changesCount: blocks.length,
        shotsCount: 0,
        pages: [{ url: 'https://x/a', title: 'A' }],
        meta: [],
        blocks,
        outside: null,
    };
}

class Query extends SiteMonitorReportQueryPort {
    searchChangesInPeriod(): never {
        throw new Error('not used');
    }
    pageHistory(): never {
        throw new Error('not used');
    }
    run: PublishedRunView | null = RUN;
    detail: CardDetailView | null = null;
    asked: unknown[] = [];
    listRuns = (): Promise<never> => Promise.reject(new Error('unused'));
    findPublishedRun = async (): Promise<PublishedRunView | null> => Promise.resolve(this.run);
    overview = (): Promise<never> => Promise.reject(new Error('unused'));
    listCards = (): Promise<never> => Promise.reject(new Error('unused'));
    getCard = async (runId: string, cardKey: string): Promise<CardDetailView | null> => {
        this.asked.push(runId, cardKey);
        return Promise.resolve(this.detail);
    };
    listAddedPages = (): Promise<never> => Promise.reject(new Error('unused'));
    listRemovedPages = (): Promise<never> => Promise.reject(new Error('unused'));
    reliability = (): Promise<never> => Promise.reject(new Error('unused'));
    findPublishedShot = (): Promise<never> => Promise.reject(new Error('unused'));
}

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
function setup() {
    const access = new Access();
    const query = new Query();
    const signer = new FakeSigner();
    return {
        access,
        query,
        signer,
        useCase: new GetChangeCardUseCase(access, query, signer, new Clk(), testSettings),
    };
}

describe('GetChangeCardUseCase', () => {
    it('rejects a user without the right', async () => {
        const { access, useCase } = setup();
        access.allowed = false;
        await expect(
            useCase.execute({ userId: 'u', date: 'latest', cardId: 'c' }),
        ).rejects.toBeInstanceOf(SiteMonitorAccessDeniedError);
    });

    it('throws RunNotFoundError and CardNotFoundError', async () => {
        const { query, useCase } = setup();
        query.run = null;
        await expect(
            useCase.execute({ userId: 'u', date: 'latest', cardId: 'c' }),
        ).rejects.toBeInstanceOf(RunNotFoundError);
        query.run = RUN;
        await expect(
            useCase.execute({ userId: 'u', date: 'latest', cardId: 'c' }),
        ).rejects.toBeInstanceOf(CardNotFoundError);
        expect(query.asked).toEqual(['run-1', 'c']);
    });

    it('turns shots into signed urls, unavailable reasons or null', async () => {
        const { query, signer, useCase } = setup();
        query.detail = card([
            block({
                key: 'changed:0',
                kind: 'changed',
                shots: {
                    old: { status: 'available' },
                    new: { status: 'unavailable', reason: 'render_error' },
                },
            }),
            block({
                key: 'added:0',
                kind: 'added',
                shots: { old: null, new: { status: 'available' } },
            }),
            block({
                key: 'removed:0',
                kind: 'removed',
                shots: { old: { status: 'available' }, new: null },
            }),
        ]);

        const result = await useCase.execute({ userId: 'u', date: 'latest', cardId: 'card-key' });

        const expiresAt = new Date(NOW.getTime() + 3600_000);
        expect(result.blocks[0].shots).toEqual({
            old: { url: '/site-monitor/shots/tok-changed_0-old', expiresAt },
            new: { unavailable: 'render_error' },
        });
        expect(result.blocks[1].shots).toEqual({
            old: null,
            new: { url: '/site-monitor/shots/tok-added_0-new', expiresAt },
        });
        expect(result.blocks[2].shots.new).toBeNull();
        expect(signer.signed[0]).toEqual({
            claims: { cardRowId: 'row-9', blockKey: 'changed:0', side: 'old' },
            expiresAt,
        });
        expect(signer.signed).toHaveLength(3);
    });

    it('exposes link pairs and does not leak internal fields', async () => {
        const { query, useCase } = setup();
        const links = {
            pairs: [{ text: 'a', old: '/o', new: '/n' }],
            removed: [],
            added: [],
        };
        query.detail = card([block({ key: 'changed:0', kind: 'changed', links })]);
        const result = await useCase.execute({ userId: 'u', date: 'latest', cardId: 'card-key' });
        expect(result.blocks[0].links).toEqual(links);
        expect(result).not.toHaveProperty('rowId');
        expect(result.blocks[0]).not.toHaveProperty('textLines');
        expect(result.pages).toEqual([{ url: 'https://x/a', title: 'A' }]);
    });
});

describe('GetChangeCardUseCase without shot links', () => {
    it('does not sign anything and returns null shots when signShots is false', async () => {
        const { query, signer, useCase } = setup();
        query.detail = card([
            block({
                key: 'b:1',
                kind: 'changed',
                shots: { old: { status: 'available' }, new: { status: 'available' } },
            }),
        ]);
        const result = await useCase.execute({
            userId: 'u',
            date: 'latest',
            cardId: 'card-key',
            signShots: false,
        });
        expect(signer.signed).toEqual([]);
        expect(result.blocks[0].shots).toEqual({ old: null, new: null });
    });
});

describe('GetChangeCardUseCase flags are independent', () => {
    const textBlock = (): ReturnType<typeof block> =>
        block({
            key: 'a:1',
            kind: 'added',
            textLines: ['x', 'y'],
            shots: { old: null, new: { status: 'available' } },
        });
    const command = { userId: 'u', date: 'latest', cardId: 'card-key' };

    it('signShots: true signs and keeps textLines out by default', async () => {
        const { query, signer, useCase } = setup();
        query.detail = card([textBlock()]);
        const result = await useCase.execute({ ...command, signShots: true });
        expect(signer.signed).toHaveLength(1);
        expect(result.blocks[0].shots.new).not.toBeNull();
        expect(result.blocks[0]).not.toHaveProperty('textLines');
    });

    it('signShots: true with includeTextLines: true signs and returns textLines', async () => {
        const { query, signer, useCase } = setup();
        query.detail = card([textBlock()]);
        const result = await useCase.execute({
            ...command,
            signShots: true,
            includeTextLines: true,
        });
        expect(signer.signed).toHaveLength(1);
        expect(result.blocks[0].textLines).toEqual(['x', 'y']);
    });

    it('signShots: false alone does not return textLines', async () => {
        const { query, signer, useCase } = setup();
        query.detail = card([textBlock()]);
        const result = await useCase.execute({ ...command, signShots: false });
        expect(signer.signed).toEqual([]);
        expect(result.blocks[0].shots).toEqual({ old: null, new: null });
        expect(result.blocks[0]).not.toHaveProperty('textLines');
    });

    it('includeTextLines: true with signShots: false returns lines without signing', async () => {
        const { query, signer, useCase } = setup();
        query.detail = card([textBlock()]);
        const result = await useCase.execute({
            ...command,
            signShots: false,
            includeTextLines: true,
        });
        expect(signer.signed).toEqual([]);
        expect(result.blocks[0].textLines).toEqual(['x', 'y']);
    });

    it('includeTextLines: false hides lines while signing', async () => {
        const { query, useCase } = setup();
        query.detail = card([textBlock()]);
        const result = await useCase.execute({ ...command, includeTextLines: false });
        expect(result.blocks[0]).not.toHaveProperty('textLines');
        expect(result.blocks[0].shots.new).not.toBeNull();
    });
});
