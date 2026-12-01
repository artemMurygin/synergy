import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SeedInputInvalidError } from '../domain/errors';
import { SeedInputSource } from './seed-input-source';

describe('SeedInputSource', () => {
    let directory: string;
    let filePath: string;

    beforeEach(async () => {
        directory = await mkdtemp(join(tmpdir(), 'seed-input-'));
        filePath = join(directory, 'employees.json');
    });

    afterEach(async () => {
        await rm(directory, { recursive: true, force: true });
    });

    it('reads the configured file', async () => {
        await writeFile(
            filePath,
            '{"users":[{"login":"ivanov","lastName":"Иванов","firstName":"Иван"}]}',
        );
        const input = await new SeedInputSource(` ${filePath} `).load();
        expect(input.users.map((user) => user.login)).toEqual(['ivanov']);
    });

    it.each([undefined, '  '])('falls back to db/seeds/employees.json (%j)', async (path) => {
        const input = await new SeedInputSource(path).load();
        expect(input.users.length).toBeGreaterThan(0);
    });

    it('reports a missing file', async () => {
        await expect(new SeedInputSource(filePath).load()).rejects.toMatchObject({
            code: 'SEED_INPUT_INVALID',
            metadata: { reason: 'cannot read the file (ENOENT)' },
        });
    });

    it.each(['{"users":[{"password":"leak-me"', '{"users":[{"login":1,"password":"leak-me"}]}'])(
        'does not leak the content of a malformed file: %s',
        async (content) => {
            await writeFile(filePath, content);
            const error: unknown = await new SeedInputSource(filePath)
                .load()
                .catch((caught: unknown) => caught);
            expect(error).toBeInstanceOf(SeedInputInvalidError);
            expect(JSON.stringify(error)).not.toContain('leak-me');
        },
    );
});
