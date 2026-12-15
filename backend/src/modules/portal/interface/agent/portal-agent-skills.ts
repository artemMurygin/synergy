import { join } from 'node:path';

export const PORTAL_AGENT_SKILLS_DIR = join(__dirname, 'skills');

/** Skill sources inside the skills folder (the skills lie right in its root). */
export const PORTAL_AGENT_SKILL_SOURCES: readonly string[] = ['/'];

export const PORTAL_AGENT_REQUIRED_SKILLS: readonly string[] = [
    'catalog-changes',
    'request-submission',
];
