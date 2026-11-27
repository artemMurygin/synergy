import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import type { PinoLogger } from 'nestjs-pino';
import { describe, expect, it } from 'vitest';
import { SiteMonitorRunPublishedEvent } from '../contracts/run-published.event';
import { RunNotFoundError, RunNotUploadingError } from '../domain/errors';
import { CreateRunUploadUseCase } from './create-run-upload.use-case';
import type { MonitorReportInput } from './monitor-report-input';
import { PublishRunUseCase } from './publish-run.use-case';
import {
    FixedClock,
    InMemoryRunRepository,
    InMemoryShotStorage,
    PassthroughTransactions,
    RecordingEvents,
    fakeLogger,
    NOW,
} from './test-doubles';
import { UploadBlockShotUseCase } from './upload-block-shot.use-case';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);

interface Context {
    runs: InMemoryRunRepository;
    storage: InMemoryShotStorage;
    events: RecordingEvents;
    transactions: PassthroughTransactions;
    logger: ReturnType<typeof fakeLogger>;
    upload: UploadBlockShotUseCase;
    publish: PublishRunUseCase;
    draft: () => Promise<{ uploadId: string; cardId: string }>;
}

function setup(): Context {
    const runs = new InMemoryRunRepository();
    const storage = new InMemoryShotStorage();
    const events = new RecordingEvents();
    const transactions = new PassthroughTransactions();
    const logger = fakeLogger();
    const create = new CreateRunUploadUseCase(runs, new FixedClock());
    const upload = new UploadBlockShotUseCase(runs, storage);
    const publish = new PublishRunUseCase(
        runs,
        storage,
        transactions,
        events,
        new FixedClock(),
        logger as unknown as PinoLogger,
    );
    const report = (): MonitorReportInput =>
        JSON.parse(
            readFileSync(
                join(__dirname, '../interface/http/__fixtures__/monitor-report.sample.json'),
                'utf8',
            ),
        ) as MonitorReportInput;
    const draft = async (): Promise<{ uploadId: string; cardId: string }> => {
        const input = report();
        const { uploadId } = await create.execute({ report: input });
        return { uploadId, cardId: input.model.cards[0].id };
    };
    return { runs, storage, events, transactions, logger, upload, publish, draft };
}

describe('PublishRunUseCase', () => {
    it('publishes the first run of the day with the event', async () => {
        const ctx = setup();
        const { uploadId } = await ctx.draft();

        const result = await ctx.publish.execute({ uploadId });

        expect(result).toEqual({ uploadId, date: '2026-11-26', missingShots: 3 });
        const run = ctx.runs.runs.get(uploadId);
        expect(run?.status).toBe('published');
        expect(run?.publishedAt).toEqual(NOW);
        expect(ctx.events.published).toHaveLength(1);
        const [event] = ctx.events.published;
        expect(event).toBeInstanceOf(SiteMonitorRunPublishedEvent);
        expect(event).toMatchObject({
            aggregateId: uploadId,
            runId: uploadId,
            date: '2026-11-26',
            firstPublication: true,
        });
        expect(ctx.transactions.commits).toBe(1);
    });

    it('counts only shots that were not uploaded as missing', async () => {
        const ctx = setup();
        const { uploadId, cardId } = await ctx.draft();
        await ctx.upload.execute({
            uploadId,
            cardKey: cardId,
            blockKey: 'changed:0',
            side: 'new',
            body: Readable.from([PNG]),
        });

        const result = await ctx.publish.execute({ uploadId });

        expect(result.missingShots).toBe(2);
    });

    it('supersedes the previous run of the day, republishes and removes the old one', async () => {
        const ctx = setup();
        const first = await ctx.draft();
        await ctx.upload.execute({
            uploadId: first.uploadId,
            cardKey: first.cardId,
            blockKey: 'changed:0',
            side: 'new',
            body: Readable.from([PNG]),
        });
        await ctx.publish.execute({ uploadId: first.uploadId });
        const second = await ctx.draft();
        ctx.runs.saves.length = 0;

        const result = await ctx.publish.execute({ uploadId: second.uploadId });

        expect(result.uploadId).toBe(second.uploadId);
        expect(ctx.runs.saves).toEqual([
            { id: first.uploadId, status: 'superseded' },
            { id: second.uploadId, status: 'published' },
        ]);
        expect(ctx.events.published).toHaveLength(2);
        expect(ctx.events.published[1]).toMatchObject({ firstPublication: false });
        expect(ctx.storage.deletedPrefixes).toEqual([first.uploadId]);
        expect(ctx.runs.runs.has(first.uploadId)).toBe(false);
        expect(ctx.runs.runs.get(second.uploadId)?.status).toBe('published');
    });

    it('is idempotent for a published run: same result, no event, no deletion', async () => {
        const ctx = setup();
        const { uploadId } = await ctx.draft();
        const first = await ctx.publish.execute({ uploadId });

        const again = await ctx.publish.execute({ uploadId });

        expect(again).toEqual(first);
        expect(ctx.events.published).toHaveLength(1);
        expect(ctx.storage.deletedPrefixes).toEqual([]);
    });

    it('refuses to publish a superseded run', async () => {
        const ctx = setup();
        const first = await ctx.draft();
        await ctx.publish.execute({ uploadId: first.uploadId });
        // второй прогон вытесняет первый, но удаление первого не прошло
        ctx.storage.failDelete = true;
        const second = await ctx.draft();
        await ctx.publish.execute({ uploadId: second.uploadId });

        await expect(ctx.publish.execute({ uploadId: first.uploadId })).rejects.toBeInstanceOf(
            RunNotUploadingError,
        );
        expect(ctx.events.published).toHaveLength(2);
    });

    it('fails for an unknown upload', async () => {
        const ctx = setup();

        await expect(ctx.publish.execute({ uploadId: crypto.randomUUID() })).rejects.toBeInstanceOf(
            RunNotFoundError,
        );
    });

    it('does not fail when removing the superseded run fails, only logs', async () => {
        const ctx = setup();
        const first = await ctx.draft();
        await ctx.publish.execute({ uploadId: first.uploadId });
        const second = await ctx.draft();
        ctx.storage.failDelete = true;

        const result = await ctx.publish.execute({ uploadId: second.uploadId });

        expect(result.uploadId).toBe(second.uploadId);
        expect(ctx.runs.runs.get(second.uploadId)?.status).toBe('published');
        expect(ctx.runs.runs.get(first.uploadId)?.status).toBe('superseded');
        expect(ctx.logger.warn).toHaveBeenCalledTimes(1);
    });

    it('logs when deleting the superseded rows fails', async () => {
        const ctx = setup();
        const first = await ctx.draft();
        await ctx.publish.execute({ uploadId: first.uploadId });
        const second = await ctx.draft();
        ctx.runs.failDelete = true;

        await expect(ctx.publish.execute({ uploadId: second.uploadId })).resolves.toBeDefined();
        expect(ctx.logger.warn).toHaveBeenCalledTimes(1);
    });
});
