import { describe, expect, it } from 'vitest';
import { RECRUITING_TOOL_NAMES } from '../../../interface/agent/recruiting-tools';
import {
    RECRUITING_AGENT_DESCRIPTION,
    buildRecruitingAgentPrompt,
} from '../../../interface/agent/recruiting-agent-prompt';

const prompt = buildRecruitingAgentPrompt();

describe('buildRecruitingAgentPrompt', () => {
    it('names all seven tools', () => {
        for (const name of RECRUITING_TOOL_NAMES) expect(prompt).toContain(name);
    });

    it('collects filters, portrait, N and the sheet, and asks for what is missing', () => {
        expect(prompt).toMatch(/фильтр/i);
        expect(prompt).toMatch(/портрет/i);
        expect(prompt).toMatch(/сколько резюме/i);
        expect(prompt).toMatch(/таблиц/i);
        expect(prompt).toMatch(/недостающ[а-я]+ спроси|спроси недостающ|чего не хватает.*спроси/i);
    });

    it('reads a screenshot of the portrait through read_portrait_image', () => {
        expect(prompt).toMatch(/скриншот[\s\S]*read_portrait_image/i);
    });

    it('splits the portrait into criteria groups', () => {
        expect(prompt).toContain('mustHave');
        expect(prompt).toContain('niceToHave');
        expect(prompt).toContain('dealBreakers');
    });

    it('runs the preview and shows the whole plan before start', () => {
        expect(prompt).toContain('preview_search');
        expect(prompt).toMatch(/план целиком/i);
        expect(prompt).toMatch(/found/);
        expect(prompt).toMatch(/available/);
    });

    it('calls start_screening only after explicit consent and shows the plan again after edits', () => {
        expect(prompt).toMatch(
            /start_screening[^.]*только после явного согласия|только после явного согласия[^.]*start_screening/i,
        );
        expect(prompt).toMatch(/после правки[^.]*план заново|правк[а-я]+[^.]*показ[а-я]+ план/i);
    });

    it('ends the turn right after start_screening without polling', () => {
        expect(prompt).toMatch(/сразу заверши ход/i);
        expect(prompt).toMatch(/не жди|не опрашивай/i);
    });

    it('covers status, cancel and explanation requests', () => {
        for (const name of ['screening_status', 'cancel_screening', 'explain_resume']) {
            expect(prompt).toContain(name);
        }
    });

    it('does not ask for personal data and does not invent filter keys', () => {
        expect(prompt).toMatch(/не придумывай/i);
        expect(prompt).toMatch(/hh/);
    });

    it('describes the specialist for the orchestrator', () => {
        expect(RECRUITING_AGENT_DESCRIPTION).toMatch(/подбор резюме|отбор резюме/i);
        expect(RECRUITING_AGENT_DESCRIPTION).toContain('hh');
        expect(RECRUITING_AGENT_DESCRIPTION).toMatch(/скриншот/i);
    });
});
