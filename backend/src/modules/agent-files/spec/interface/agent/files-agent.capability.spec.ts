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
    FILES_AGENT_DESCRIPTION,
    buildFilesAgentPrompt,
} from '../../../interface/agent/files-agent-prompt';
import { DocumentSkills } from '../../../interface/agent/document-skills';
import { FilesAgentCapability } from '../../../interface/agent/files-agent.capability';

const model = { name: 'fake-model' } as unknown as BaseChatModel;
const ctx = AgentRunContext.create({ userId: 'u-1', threadId: 't-1' });
const script = { run: { execute: vi.fn() }, limits: {} };
const deps = (viewImage: unknown, scriptDeps: unknown = script): FileToolsDeps =>
    ({
        viewImage,
        script: scriptDeps,
        importFile: {},
        files: {},
        xlsx: {},
        docx: {},
        presentation: {},
        verify: {},
        publish: {},
    }) as unknown as FileToolsDeps;

beforeEach(() => {
    createAgent.mockReset();
    createAgent.mockReturnValue({ invoke: vi.fn() });
    skillsMiddleware.mockReset();
    skillsMiddleware.mockReturnValue([{ name: 'SkillsMiddleware' }]);
});

describe('FilesAgentCapability', () => {
    const capability = new FilesAgentCapability(deps({ execute: vi.fn() }), model);

    it('имя, описание и fork-режим', () => {
        expect(capability.name).toBe('files');
        expect(capability.description).toBe(FILES_AGENT_DESCRIPTION);
        expect(capability.mode).toBe('fork');
    });

    it('собирает агента с инструментами и промптом, checkpointer передаётся', () => {
        const checkpointer = {} as BaseCheckpointSaver;

        capability.buildAgent(ctx, { checkpointer });

        const args = createAgent.mock.calls[0]?.[0] as {
            model: unknown;
            tools: { name: string }[];
            systemPrompt: string;
            checkpointer: unknown;
        };
        expect(args.model).toBe(model);
        expect(args.systemPrompt).toBe(
            buildFilesAgentPrompt({ visionEnabled: true, scriptEnabled: true }),
        );
        const names = args.tools.map((t) => t.name);
        expect(names).toEqual(
            expect.arrayContaining(['publish_file', 'file_verify', 'docx_edit', 'pptx_read']),
        );
        expect(names).toContain('run_script');
        expect(names).not.toContain('pptx_create');
        expect(names).not.toContain('pptx_edit');
        expect(args.checkpointer).toBe(checkpointer);
    });

    it('без checkpointer ключ не передаётся', () => {
        capability.buildAgent(ctx);
        expect(createAgent.mock.calls[0]?.[0]).not.toHaveProperty('checkpointer');
    });

    it('без vision нет view_image ни в инструментах, ни в промпте', () => {
        new FilesAgentCapability(deps(null), model).buildAgent(ctx);

        const args = createAgent.mock.calls[0]?.[0] as {
            tools: { name: string }[];
            systemPrompt: string;
        };
        expect(args.tools.map((t) => t.name)).not.toContain('view_image');
        expect(args.systemPrompt).not.toContain('view_image');
    });

    it('нет инструментов и упоминаний Google', () => {
        capability.buildAgent(ctx);
        const args = createAgent.mock.calls[0]?.[0] as {
            tools: { name: string }[];
            systemPrompt: string;
        };
        expect(
            args.tools.map((t) => t.name).filter((n) => /^g(file|doc|sheet|slides)/.test(n)),
        ).toEqual([]);
        expect(args.systemPrompt).not.toMatch(/google/i);
    });

    it('подключает скиллы только для чтения: files и scripts при включённом запуске', () => {
        capability.buildAgent(ctx);

        expect(skillsMiddleware).toHaveBeenCalledWith({
            rootDir: DocumentSkills.ROOT_DIR,
            sources: ['/files', '/brand', '/scripts'],
        });
        const args = createAgent.mock.calls[0]?.[0] as { middleware: unknown };
        expect(args.middleware).toEqual([{ name: 'SkillsMiddleware' }]);
    });

    it('при выключенном запуске: без /scripts, без run_script, промпт без run_script', () => {
        new FilesAgentCapability(deps(null, null), model).buildAgent(ctx);

        expect(skillsMiddleware).toHaveBeenCalledWith({
            rootDir: DocumentSkills.ROOT_DIR,
            sources: ['/files', '/brand'],
        });
        const args = createAgent.mock.calls[0]?.[0] as {
            tools: { name: string }[];
            systemPrompt: string;
        };
        expect(args.tools.map((t) => t.name)).not.toContain('run_script');
        expect(args.systemPrompt).not.toContain('run_script');
    });
});
