import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { InvalidMonitorReportError } from '../domain/errors';
import { CreateRunUploadUseCase } from './create-run-upload.use-case';
import type { MonitorReportInput } from './monitor-report-input';
import { FixedClock, InMemoryRunRepository, NOW } from './test-doubles';

function sample(): MonitorReportInput {
    return JSON.parse(
        readFileSync(
            join(__dirname, '../interface/http/__fixtures__/monitor-report.sample.json'),
            'utf8',
        ),
    ) as MonitorReportInput;
}

function setup(): { runs: InMemoryRunRepository; useCase: CreateRunUploadUseCase } {
    const runs = new InMemoryRunRepository();
    return { runs, useCase: new CreateRunUploadUseCase(runs, new FixedClock()) };
}

describe('CreateRunUploadUseCase', () => {
    it('stores an uploading draft and returns expected shots', async () => {
        const { runs, useCase } = setup();
        const report = sample();

        const result = await useCase.execute({ report });

        expect(result.date).toBe('2026-11-26');
        const run = runs.runs.get(result.uploadId);
        expect(run?.status).toBe('uploading');
        expect(run?.createdAt).toEqual(NOW);
        expect(runs.drafts.get(result.uploadId)?.cards).toHaveLength(3);
        const [a, b] = report.model.cards;
        expect(result.expectedShots).toEqual([
            { cardId: a.id, blockKey: 'changed:0', side: 'old' },
            { cardId: a.id, blockKey: 'changed:0', side: 'new' },
            { cardId: b.id, blockKey: 'added:0', side: 'new' },
        ]);
    });

    it('does not touch the published run of the day', async () => {
        const { runs, useCase } = setup();
        const first = await useCase.execute({ report: sample() });
        const second = await useCase.execute({ report: sample() });

        expect(second.uploadId).not.toBe(first.uploadId);
        expect(runs.runs.size).toBe(2);
    });

    it('rejects an invalid report without saving anything', async () => {
        const { runs, useCase } = setup();
        const report = sample();
        report.model.header.date = 'вчера';

        await expect(useCase.execute({ report })).rejects.toBeInstanceOf(InvalidMonitorReportError);
        expect(runs.runs.size).toBe(0);
    });
});
