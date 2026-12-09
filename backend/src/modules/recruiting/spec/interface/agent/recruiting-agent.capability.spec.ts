/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call -- mocked createAgent arguments */
import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentRunContext } from '../../../../../shared/agent-capability';

const createAgent = vi.hoisted(() => vi.fn());

vi.mock('langchain', async (importOriginal) => ({
    ...(await importOriginal<Record<string, unknown>>()),
    createAgent,
}));

import { RecruitingAgentCapability } from '../../../interface/agent/recruiting-agent.capability';
import { RECRUITING_AGENT_DESCRIPTION } from '../../../interface/agent/recruiting-agent-prompt';
import {
    RECRUITING_TOOL_NAMES,
    type RecruitingToolsDeps,
} from '../../../interface/agent/recruiting-tools';

const model = { name: 'fake' } as unknown as BaseChatModel;
const deps = { responseMaxChars: 12000 } as unknown as RecruitingToolsDeps;
const ctx = AgentRunContext.create({ userId: 'u-1', threadId: 't-1' });

beforeEach(() => {
    createAgent.mockReset();
    createAgent.mockReturnValue({ fake: 'agent' });
});

describe('RecruitingAgentCapability', () => {
    it('is a fork capability named recruiting: it sees the chat history', () => {
        const capability = new RecruitingAgentCapability(deps, model);

        expect(capability.name).toBe('recruiting');
        expect(capability.mode).toBe('fork');
        expect(capability.description).toBe(RECRUITING_AGENT_DESCRIPTION);
    });

    it('builds the agent per run with the seven tools and the prompt', () => {
        const capability = new RecruitingAgentCapability(deps, model);
        const checkpointer = { saver: true } as never;

        expect(capability.buildAgent(ctx, { checkpointer })).toEqual({ fake: 'agent' });
        const args = createAgent.mock.calls[0][0];
        expect(args.model).toBe(model);
        expect(args.checkpointer).toBe(checkpointer);
        expect(args.tools.map((t: { name: string }) => t.name).sort()).toEqual(
            [...RECRUITING_TOOL_NAMES].sort(),
        );
        expect(args.systemPrompt).toContain('start_screening');
    });

    it('passes no checkpointer when none is given', () => {
        new RecruitingAgentCapability(deps, model).buildAgent(ctx);

        expect(createAgent.mock.calls[0][0]).not.toHaveProperty('checkpointer');
    });
});
