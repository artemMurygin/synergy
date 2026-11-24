import type { ConfigService } from '@nestjs/config';
import { describe, expect, it } from 'vitest';
import { EnvTasksSettings } from './env-tasks-settings';

function config(values: Record<string, unknown>): ConfigService<never, true> {
    return { get: (key: string) => values[key] } as unknown as ConfigService<never, true>;
}

describe('EnvTasksSettings', () => {
    it('converts megabytes to bytes and exposes limits', () => {
        const settings = new EnvTasksSettings(
            config({
                TASKS_MAX_FILE_SIZE_MB: 20,
                TASKS_MAX_FILES_PER_TASK: 10,
                FILES_DOWNLOAD_LINK_TTL_SEC: 120,
            }),
        );

        expect(settings.maxFileSizeBytes).toBe(20 * 1024 * 1024);
        expect(settings.maxFilesPerTask).toBe(10);
        expect(settings.downloadLinkTtlSec).toBe(120);
    });
});
