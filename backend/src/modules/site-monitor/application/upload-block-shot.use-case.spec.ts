import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import {
    InvalidShotImageError,
    RunNotFoundError,
    RunNotUploadingError,
    ShotNotExpectedError,
} from '../domain/errors';
import { CreateRunUploadUseCase } from './create-run-upload.use-case';
import type { MonitorReportInput } from './monitor-report-input';
import { FixedClock, InMemoryRunRepository, InMemoryShotStorage } from './test-doubles';
import { UploadBlockShotUseCase, type UploadBlockShotCommand } from './upload-block-shot.use-case';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

interface Context {
    runs: InMemoryRunRepository;
    storage: InMemoryShotStorage;
    uploadId: string;
    cardId: string;
    useCase: UploadBlockShotUseCase;
}

async function setup(): Promise<Context> {
    const runs = new InMemoryRunRepository();
    const storage = new InMemoryShotStorage();
    const report = JSON.parse(
        readFileSync(
            join(__dirname, '../interface/http/__fixtures__/monitor-report.sample.json'),
            'utf8',
        ),
    ) as MonitorReportInput;
    const { uploadId } = await new CreateRunUploadUseCase(runs, new FixedClock()).execute({
        report,
    });
    return {
        runs,
        storage,
        uploadId,
        cardId: report.model.cards[0].id,
        useCase: new UploadBlockShotUseCase(runs, storage),
    };
}

function input(
    base: { uploadId: string; cardId: string },
    over: Partial<{ blockKey: string; side: string; body: Readable; cardKey: string }> = {},
): UploadBlockShotCommand {
    return {
        uploadId: base.uploadId,
        cardKey: over.cardKey ?? base.cardId,
        blockKey: over.blockKey ?? 'changed:0',
        side: over.side ?? 'new',
        body: over.body ?? Readable.from([PNG]),
    };
}

describe('UploadBlockShotUseCase', () => {
    it('stores a PNG under the run prefix and marks the shot uploaded', async () => {
        const ctx = await setup();

        await ctx.useCase.execute(input(ctx));

        const [key] = [...ctx.storage.objects.keys()];
        expect(key).toMatch(
            new RegExp(
                `^site-monitor/${ctx.uploadId}/${ctx.cardId}/changed:0-new-[0-9a-f-]{36}\\.png$`,
            ),
        );
        expect(ctx.storage.objects.get(key)).toEqual(PNG);
        const shot = ctx.runs.runs
            .get(ctx.uploadId)
            ?.shots.find((candidate) => candidate.side === 'new' && candidate.objectKey === key);
        expect(shot?.sizeBytes).toBe(PNG.length);
        // точечная запись снимка, без перезаписи агрегата целиком
        expect(ctx.runs.saves).toHaveLength(0);
    });

    it('accepts a PNG split into tiny chunks', async () => {
        const ctx = await setup();
        const body = Readable.from([PNG.subarray(0, 3), PNG.subarray(3, 5), PNG.subarray(5)]);

        await ctx.useCase.execute(input(ctx, { body }));

        expect([...ctx.storage.objects.values()][0]).toEqual(PNG);
    });

    it('replaces the shot on repeated upload', async () => {
        const ctx = await setup();
        const second = Buffer.concat([PNG, Buffer.from([9, 9])]);

        await ctx.useCase.execute(input(ctx));
        await ctx.useCase.execute(input(ctx, { body: Readable.from([second]) }));

        expect(ctx.storage.objects.size).toBe(1);
        expect([...ctx.storage.objects.values()][0]).toEqual(second);
        // прежний объект снимка удалён, object_key указывает на новый
        expect(ctx.storage.deletedKeys).toHaveLength(1);
        const shot = ctx.runs.runs.get(ctx.uploadId)?.shots.find((s) => s.objectKey !== null);
        expect(ctx.storage.objects.has(shot?.objectKey ?? '')).toBe(true);
    });

    it('keeps the previous object and object_key when publish wins the race, and removes the new object', async () => {
        const ctx = await setup();
        await ctx.useCase.execute(input(ctx));
        const before = ctx.runs.runs.get(ctx.uploadId)?.shots.find((s) => s.objectKey !== null);
        const previousKey = before?.objectKey ?? '';
        const previousBody = ctx.storage.objects.get(previousKey);
        // publish между проверкой и записью: use case видит uploading, запись в БД отклоняется
        ctx.runs.recordShot = async () => Promise.resolve(null);

        await expect(
            ctx.useCase.execute(input(ctx, { body: Readable.from([Buffer.concat([PNG, PNG])]) })),
        ).rejects.toBeInstanceOf(RunNotUploadingError);

        const after = ctx.runs.runs.get(ctx.uploadId)?.shots.find((s) => s.objectKey !== null);
        expect(after?.objectKey).toBe(previousKey);
        expect(ctx.storage.objects.size).toBe(1);
        expect(ctx.storage.objects.get(previousKey)).toEqual(previousBody);
    });

    it('rejects a body that is not a PNG by signature and stores nothing', async () => {
        const ctx = await setup();
        const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46]);

        await expect(
            ctx.useCase.execute(input(ctx, { body: Readable.from([jpeg]) })),
        ).rejects.toBeInstanceOf(InvalidShotImageError);
        await expect(
            ctx.useCase.execute(input(ctx, { body: Readable.from([Buffer.from([0x89, 0x50])]) })),
        ).rejects.toBeInstanceOf(InvalidShotImageError);
        expect(ctx.storage.objects.size).toBe(0);
    });

    it('rejects a shot that is not expected', async () => {
        const ctx = await setup();

        // у блока changed:0 второй карточки нет такой позиции; у добавленного нет old
        await expect(
            ctx.useCase.execute(input(ctx, { blockKey: 'changed:7' })),
        ).rejects.toBeInstanceOf(ShotNotExpectedError);
        await expect(
            ctx.useCase.execute(input(ctx, { cardKey: 'f'.repeat(64) })),
        ).rejects.toBeInstanceOf(ShotNotExpectedError);
        expect(ctx.storage.objects.size).toBe(0);
    });

    it('rejects an upload into a published run', async () => {
        const ctx = await setup();
        ctx.runs.runs.get(ctx.uploadId)?.publish(new Date());

        await expect(ctx.useCase.execute(input(ctx))).rejects.toBeInstanceOf(RunNotUploadingError);
        expect(ctx.storage.objects.size).toBe(0);
    });

    it('fails for an unknown upload', async () => {
        const ctx = await setup();

        await expect(
            ctx.useCase.execute(input({ uploadId: crypto.randomUUID(), cardId: ctx.cardId })),
        ).rejects.toBeInstanceOf(RunNotFoundError);
    });
});
