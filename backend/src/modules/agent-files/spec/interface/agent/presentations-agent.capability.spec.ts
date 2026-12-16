import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import type { BaseCheckpointSaver } from '@langchain/langgraph';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentRunContext } from '../../../../../shared/agent-capability';
import type { FileToolsDeps } from '../../../interface/agent/file-tools';

const createAgent = vi.hoisted(() => vi.fn());
const skillsMiddleware = vi.hoisted(() => vi.fn());

vi.mock('../../../../../shared/agent-skills', async (importOriginal) => ({
    ...(await importOriginal<Record<string, unknown>>()),
    createReadOnlySkillsMiddleware: skillsMiddleware,
}));

vi.mock('langchain', async (importOriginal) => ({
    ...(await importOriginal<Record<string, unknown>>()),
    createAgent,
}));

import {
    PRESENTATIONS_AGENT_DESCRIPTION,
    buildPresentationsAgentPrompt,
} from '../../../interface/agent/presentations-agent-prompt';
import { DocumentSkills } from '../../../interface/agent/document-skills';
import { PresentationsAgentCapability } from '../../../interface/agent/presentations-agent.capability';

const model = { name: 'fake-model' } as unknown as BaseChatModel;
const ctx = AgentRunContext.create({ userId: 'u-1', threadId: 't-1' });
const script = { run: { execute: vi.fn() }, limits: {} };
const deps = {
    viewImage: null,
    script,
    importFile: {},
    files: {},
    xlsx: {},
    docx: {},
    presentation: {},
    verify: {},
    publish: {},
} as unknown as FileToolsDeps;

beforeEach(() => {
    createAgent.mockReset();
    createAgent.mockReturnValue({ invoke: vi.fn() });
    skillsMiddleware.mockReset();
    skillsMiddleware.mockReturnValue([{ name: 'SkillsMiddleware' }]);
});

describe('PresentationsAgentCapability', () => {
    const capability = new PresentationsAgentCapability(deps, model);

    it('имя, описание и fork-режим', () => {
        expect(capability.name).toBe('presentations');
        expect(capability.description).toBe(PRESENTATIONS_AGENT_DESCRIPTION);
        expect(capability.mode).toBe('fork');
    });

    it('собирает агента с инструментами презентаций и промптом, checkpointer передаётся', () => {
        const checkpointer = {} as BaseCheckpointSaver;

        capability.buildAgent(ctx, { checkpointer });

        const args = createAgent.mock.calls[0]?.[0] as {
            model: unknown;
            tools: { name: string }[];
            systemPrompt: string;
            checkpointer: unknown;
        };
        expect(args.model).toBe(model);
        expect(args.systemPrompt).toBe(buildPresentationsAgentPrompt({ scriptEnabled: true }));
        expect(args.tools.map((t) => t.name)).toEqual(
            expect.arrayContaining(['pptx_read', 'pptx_edit', 'publish_file', 'run_script']),
        );
        expect(args.tools.map((t) => t.name)).not.toContain('pptx_create');
        expect(args.checkpointer).toBe(checkpointer);
    });

    it('без checkpointer ключ не передаётся', () => {
        capability.buildAgent(ctx);
        expect(createAgent.mock.calls[0]?.[0]).not.toHaveProperty('checkpointer');
    });

    it('подключает скиллы только для чтения: presentations и scripts при включённом запуске', () => {
        capability.buildAgent(ctx);

        expect(skillsMiddleware).toHaveBeenCalledWith({
            rootDir: DocumentSkills.ROOT_DIR,
            sources: ['/presentations', '/brand', '/scripts'],
        });
        const args = createAgent.mock.calls[0]?.[0] as { middleware: unknown };
        expect(args.middleware).toEqual([{ name: 'SkillsMiddleware' }]);
    });

    it('при выключенном запуске: без /scripts, без run_script, промпт без run_script', () => {
        new PresentationsAgentCapability({ ...deps, script: null }, model).buildAgent(ctx);

        expect(skillsMiddleware).toHaveBeenCalledWith({
            rootDir: DocumentSkills.ROOT_DIR,
            sources: ['/presentations', '/brand'],
        });
        const args = createAgent.mock.calls[0]?.[0] as {
            tools: { name: string }[];
            systemPrompt: string;
        };
        expect(args.tools.map((t) => t.name)).not.toContain('run_script');
        expect(args.systemPrompt).not.toContain('run_script');
    });
});
