import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import type { BaseCheckpointSaver } from '@langchain/langgraph';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentRunContext } from '../../../../shared/agent-capability';
import type { FileToolsDeps } from './file-tools';
import type { GoogleFileToolsDeps } from './google-file-tools';

const createAgent = vi.hoisted(() => vi.fn());

vi.mock('langchain', async (importOriginal) => ({
    ...(await importOriginal<Record<string, unknown>>()),
    createAgent,
}));

import { FILES_AGENT_DESCRIPTION, buildFilesAgentPrompt } from './files-agent-prompt';
import { FilesAgentCapability } from './files-agent.capability';

const model = { name: 'fake-model' } as unknown as BaseChatModel;
const ctx = AgentRunContext.create({ userId: 'u-1', threadId: 't-1' });
const deps = (viewImage: unknown): FileToolsDeps =>
    ({
        viewImage,
        importFile: {},
        files: {},
        xlsx: {},
        docx: {},
        publish: {},
    }) as unknown as FileToolsDeps;

beforeEach(() => {
    createAgent.mockReset();
    createAgent.mockReturnValue({ invoke: vi.fn() });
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
            buildFilesAgentPrompt({ visionEnabled: true, googleEnabled: false, templates: [] }),
        );
        expect(args.tools.map((t) => t.name)).toContain('publish_file');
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

    it('без Google нет инструментов gfile_/gdoc_ и раздела в промпте', () => {
        capability.buildAgent(ctx);
        const args = createAgent.mock.calls[0]?.[0] as {
            tools: { name: string }[];
            systemPrompt: string;
        };
        expect(
            args.tools
                .map((t) => t.name)
                .filter((n) => /^g(file|doc|sheet|slides|templates)_/.test(n)),
        ).toEqual([]);
        expect(args.systemPrompt).not.toMatch(/google/i);
    });

    it('с Google регистрирует 15 инструментов и раздел с шаблонами', () => {
        const templates = [
            { key: 'report', kind: 'document' as const, title: 'Отчёт', purpose: 'отчёты' },
        ];
        const google = { deps: {} as unknown as GoogleFileToolsDeps, templates };
        new FilesAgentCapability(deps({ execute: vi.fn() }), model, undefined, google).buildAgent(
            ctx,
        );

        const args = createAgent.mock.calls[0]?.[0] as {
            tools: { name: string }[];
            systemPrompt: string;
        };
        const names = args.tools.map((t) => t.name);
        for (const n of [
            'gfile_list',
            'gdoc_create',
            'gsheet_apply',
            'gslides_create',
            'gfile_deliver',
        ])
            expect(names).toContain(n);
        expect(names.filter((n) => /^g(file|doc|sheet|slides|templates)_/.test(n))).toHaveLength(
            15,
        );
        expect(names).toContain('publish_file');
        expect(args.systemPrompt).toBe(
            buildFilesAgentPrompt({ visionEnabled: true, googleEnabled: true, templates }),
        );
    });

    it('google = null равносильно выключенной интеграции', () => {
        new FilesAgentCapability(deps(null), model, undefined, null).buildAgent(ctx);
        const args = createAgent.mock.calls[0]?.[0] as { systemPrompt: string };
        expect(args.systemPrompt).not.toMatch(/google/i);
    });
});
