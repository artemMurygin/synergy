import { join } from 'node:path';

/**
 * Folder with the skills of the tasks agent, next to this module: `src/...` in tests,
 * `dist/...` in the build (nest-cli copies the `SKILL.md` files as assets).
 */
export const TASKS_AGENT_SKILLS_DIR = join(__dirname, 'skills');

/** Skill sources inside the skills folder (the skills lie right in its root). */
export const TASKS_AGENT_SKILL_SOURCES: readonly string[] = ['/'];

/** Skills the tasks agent cannot work without: creation needs its confirmation rules. */
export const TASKS_AGENT_REQUIRED_SKILLS: readonly string[] = ['task-creation'];
