import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { assertSkillsPresent } from '../../../../shared/agent-skills';
import { TASKS_AGENT_REQUIRED_SKILLS, TASKS_AGENT_SKILLS_DIR } from './tasks-agent-skills';

const dirs: string[] = [];

afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('tasks agent skills', () => {
    it('accepts the skills folder next to the module', () => {
        expect(() => {
            assertSkillsPresent(TASKS_AGENT_SKILLS_DIR, TASKS_AGENT_REQUIRED_SKILLS);
        }).not.toThrow();
    });

    it('fails fast when the task-creation skill is missing', () => {
        const dir = mkdtempSync(join(tmpdir(), 'tasks-skills-'));
        dirs.push(dir);
        expect(() => {
            assertSkillsPresent(dir, TASKS_AGENT_REQUIRED_SKILLS);
        }).toThrow(/task-creation/);
    });
});
