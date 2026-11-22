import { describe, expect, it } from 'vitest';
import type { AgentCapability } from '../../../shared/agent-capability';
import { buildOrchestratorPrompt } from './orchestrator-prompt';
import { SPEC_WIDGETS_PROMPT } from './spec-widgets-prompt';

const capabilities: AgentCapability[] = [
    {
        name: 'tasks',
        description: 'Описание tasks',
        mode: 'fork',
        buildAgent: () => {
            throw new Error('not used');
        },
    },
];

describe('buildOrchestratorPrompt', () => {
    it('leaves the prompt unchanged when spec widgets are off', () => {
        const base = buildOrchestratorPrompt(capabilities);

        expect(buildOrchestratorPrompt(capabilities, { specWidgets: false })).toBe(base);
        expect(base).not.toContain(SPEC_WIDGETS_PROMPT);
        expect(base.endsWith('Не упоминай специалистов и инструменты.')).toBe(true);
    });

    it('appends the spec instruction after the base prompt when spec widgets are on', () => {
        const base = buildOrchestratorPrompt(capabilities);
        const prompt = buildOrchestratorPrompt(capabilities, { specWidgets: true });

        expect(prompt).toBe(`${base}\n\n${SPEC_WIDGETS_PROMPT}`);
        expect(prompt).toContain('Table');
        expect(prompt).toContain('```spec');
    });
});
