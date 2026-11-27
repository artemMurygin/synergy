import { describe, expect, it } from 'vitest';
import {
    CATALOG_CHANGES_SKILL,
    REQUEST_SUBMISSION_SKILL,
    buildPortalAgentPrompt,
} from './portal-agent-prompt';

const TOOLS = [
    'get_catalog',
    'get_agent_guide',
    'get_archive',
    'list_departments',
    'submit_request',
    'list_my_requests',
    'get_request',
    'create_product',
    'update_product',
    'set_product_departments',
    'create_agent',
    'update_agent',
    'archive_agent',
    'restore_agent',
    'create_skill',
    'update_skill',
    'change_skill_status',
    'archive_skill',
    'restore_skill',
    'save_agent_guide',
];

describe('buildPortalAgentPrompt', () => {
    const prompt = buildPortalAgentPrompt();

    it('states the role and lists every tool', () => {
        expect(prompt).toMatch(/специалист по порталу/i);
        for (const name of TOOLS) expect(prompt).toContain(name);
    });

    it('forbids inventing values, shows no ids and asks when a name is ambiguous', () => {
        expect(prompt).toMatch(/не придумывай/i);
        expect(prompt).toMatch(/переспроси/i);
        expect(prompt).toMatch(/идентификаторы .*не показывай/i);
    });

    it('does not repeat a call after a permission denial', () => {
        expect(prompt).toMatch(/не повторяй/i);
        expect(prompt).toMatch(/по правам/i);
    });

    it('sends catalog changes and submissions through their skills', () => {
        expect(prompt).toContain(CATALOG_CHANGES_SKILL);
        expect(prompt).toContain(REQUEST_SUBMISSION_SKILL);
        expect(CATALOG_CHANGES_SKILL).toBe('catalog-changes');
        expect(REQUEST_SUBMISSION_SKILL).toBe('request-submission');
    });

    it('answers "what can you do" from launched skills only', () => {
        expect(prompt).toContain('get_catalog { onlyLaunched: true }');
        expect(prompt).toMatch(/в разработке/i);
    });

    it('keeps deletion, request review, bugs, users and roles in the portal', () => {
        expect(prompt).toMatch(/удаление/i);
        expect(prompt).toMatch(/разбор заявок/i);
        expect(prompt).toMatch(/баги/i);
        expect(prompt).toMatch(/пользователи и роли/i);
        expect(prompt).toMatch(/только в портале/i);
    });

    it('offers the archive instead of deleting an agent', () => {
        expect(prompt).toMatch(/удали агента/i);
        expect(prompt).toMatch(/архив/i);
    });
});
