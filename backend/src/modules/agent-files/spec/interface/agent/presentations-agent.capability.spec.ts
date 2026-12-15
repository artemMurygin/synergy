import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import type { BaseCheckpointSaver } from '@langchain/langgraph';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentRunContext } from '../../../../../shared/agent-capability';
import type { FileToolsDeps } from '../../../interface/agent/file-tools';

const createAgent = vi.hoisted(() => vi.fn());

vi.mock('langchain', async (importOriginal) => ({
    ...(await importOriginal<Record<string, unknown>>()),
    createAgent,
}));

import {
    PRESENTATIONS_AGENT_DESCRIPTION,
    buildPresentationsAgentPrompt,
} from '../../../interface/agent/presentations-agent-prompt';
import { PresentationsAgentCapability } from '../../../interface/agent/presentations-agent.capability';

const model = { name: 'fake-model' } as unknown as BaseChatModel;
const ctx = AgentRunContext.create({ userId: 'u-1', threadId: 't-1' });
const deps = {
    viewImage: null,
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
        expect(args.systemPrompt).toBe(buildPresentationsAgentPrompt());
        expect(args.tools.map((t) => t.name)).toEqual(
            expect.arrayContaining(['pptx_read', 'pptx_edit', 'publish_file']),
        );
        expect(args.tools.map((t) => t.name)).not.toContain('pptx_create');
        expect(args.checkpointer).toBe(checkpointer);
    });

    it('без checkpointer ключ не передаётся', () => {
        capability.buildAgent(ctx);
        expect(createAgent.mock.calls[0]?.[0]).not.toHaveProperty('checkpointer');
    });
});
