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

        expect(prompt.startsWith(`${base}\n\n${SPEC_WIDGETS_PROMPT}`)).toBe(true);
        expect(prompt.startsWith(`${base}\n\n`)).toBe(true);
        expect(prompt).toContain('ProgramList');
        expect(prompt).toContain('```spec');
    });

    describe('program list instruction', () => {
        const on = (): string => buildOrchestratorPrompt(capabilities, { specWidgets: true });

        it('asks the specialist to return programs structurally', () => {
            expect(on()).toMatch(/специалист.*по подбору программ/i);
            expect(on()).toContain('идентификатор');
            expect(on()).toContain('название');
            expect(on()).toMatch(/поля по колонкам/);
        });

        it('forbids retelling numbers from memory and puts important columns first', () => {
            expect(on()).toContain('ProgramList');
            expect(on()).toMatch(/без пересказа цифр по памяти/);
            expect(on()).toMatch(/важные колонки.*первыми/);
        });

        it('does not add it when the flag is off', () => {
            expect(buildOrchestratorPrompt(capabilities)).not.toContain('поля по колонкам');
        });
    });
});
