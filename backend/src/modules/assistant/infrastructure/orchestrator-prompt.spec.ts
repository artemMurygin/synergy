import { describe, expect, it, vi } from 'vitest';
import type { AgentCapability, AgentCapabilityMode } from '../../../shared/agent-capability';
import { buildOrchestratorPrompt } from './orchestrator-prompt';
import { SPEC_WIDGETS_PROMPT } from './spec-widgets-prompt';

function capability(name: string, mode: AgentCapabilityMode): AgentCapability {
    return {
        name,
        description: `Описание ${name}`,
        mode,
        buildAgent: vi.fn<AgentCapability['buildAgent']>(),
    };
}

describe('buildOrchestratorPrompt', () => {
    it('is in Russian, routes by capability descriptions', () => {
        const prompt = buildOrchestratorPrompt([
            capability('catalog', 'isolated'),
            capability('tasks', 'fork'),
        ]);

        expect(prompt).toMatch(/[а-я]/i);
        expect(prompt).toContain('catalog');
        expect(prompt).toContain('Описание catalog');
        expect(prompt).toContain('Описание tasks');
    });

    it('routes recordings and transcripts to meetings', () => {
        const prompt = buildOrchestratorPrompt([
            capability('catalog', 'isolated'),
            capability('meetings', 'fork'),
        ]);

        expect(prompt).toContain('Описание meetings');
        expect(prompt).toMatch(/запис\S* встреч/i);
    });

    it('hands the meeting task list to tasks by reference, without retelling it', () => {
        const prompt = buildOrchestratorPrompt([
            capability('tasks', 'fork'),
            capability('meetings', 'fork'),
        ]);

        expect(prompt).toMatch(/список задач/i);
        expect(prompt).toMatch(/из предыдущего ответа/i);
        expect(prompt).toMatch(/не пересказывай/i);
        expect(prompt).toMatch(/основани/i);
    });

    it('bans answering programs, courses, prices and admission from memory', () => {
        const prompt = buildOrchestratorPrompt([capability('catalog', 'isolated')]);

        expect(prompt).toMatch(
            /программам, курсам, ценам, поступлению, задачам, встречам и звонкам из собственных знаний/,
        );
        expect(prompt).toMatch(/ни к программам, курсам, ценам и поступлению/);
        expect(prompt).toMatch(/программами, курсами, ценами и поступлением, задачами/);
        expect(prompt).not.toMatch(/ценовой политикой/);
    });

    it('passes source_id from the "Записи:" block of the previous answer to the catalog agent', () => {
        const prompt = buildOrchestratorPrompt([capability('catalog', 'isolated')]);

        expect(prompt).toContain('source_id');
        expect(prompt).toContain('«Записи:»');
        expect(prompt).toMatch(/предыдущего ответа/);
    });

    it('does not show the "Записи:" block to the user', () => {
        const prompt = buildOrchestratorPrompt([capability('catalog', 'isolated')]);

        expect(prompt).toMatch(/блок «Записи:» (?:пользователю )?не показывай/i);
    });

    describe('spec widgets', () => {
        const capabilities = [capability('tasks', 'fork')];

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
                expect(on()).toMatch(/специалист.*по каталогу/i);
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
});
