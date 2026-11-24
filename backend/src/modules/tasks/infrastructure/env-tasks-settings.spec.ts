import { describe, expect, it } from 'vitest';
import { FILES_CONFIG } from '../../files/files.config';
import { TASKS_AGENT_CONFIG, TASKS_CONFIG } from '../tasks.config';
import { EnvTasksSettings } from './env-tasks-settings';

describe('EnvTasksSettings', () => {
    it('converts megabytes to bytes and takes the link TTL from FILES_CONFIG', () => {
        const settings = new EnvTasksSettings();

        expect(settings.maxFileSizeBytes).toBe(20 * 1024 * 1024);
        expect(settings.maxFilesPerTask).toBe(10);
        expect(settings.downloadLinkTtlSec).toBe(FILES_CONFIG.base.downloadLinkTtlSec);
        expect(settings.downloadLinkTtlSec).toBe(300);
    });
});

describe('TASKS_CONFIG', () => {
    it('keeps attachment limits and the agent model', () => {
        expect(TASKS_CONFIG.forProfile('production')).toMatchObject({
            maxFileSizeMb: 20,
            maxFilesPerTask: 10,
        });
        expect(TASKS_AGENT_CONFIG.model.name).toBe('anthropic/claude-haiku-5.5');
    });
});
