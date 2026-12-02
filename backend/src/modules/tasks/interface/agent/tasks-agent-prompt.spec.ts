import { describe, expect, it } from 'vitest';
import { buildTasksAgentPrompt } from './tasks-agent-prompt';
import { ABBREVIATIONS_PROMPT } from '../../../../shared/glossary/abbreviations';

describe('buildTasksAgentPrompt(now)', () => {
    it('states the weekday, date and time in Europe/Moscow', () => {
        const prompt = buildTasksAgentPrompt(new Date('2026-11-11T09:05:00.000Z'));

        expect(prompt).toContain('Сейчас: среда, 11.11.2026 12:05, Europe/Moscow (UTC+3).');
    });

    it('rolls over to the next Moscow day when UTC is still on the previous one', () => {
        const prompt = buildTasksAgentPrompt(new Date('2026-11-11T22:30:00.000Z'));

        expect(prompt).toContain('Сейчас: четверг, 12.11.2026 01:30, Europe/Moscow (UTC+3).');
    });

    it('uses a 24-hour clock with leading zeros', () => {
        const prompt = buildTasksAgentPrompt(new Date('2027-01-03T21:00:00.000Z'));

        expect(prompt).toContain('Сейчас: понедельник, 04.01.2027 00:00, Europe/Moscow (UTC+3).');
    });

    it('depends only on now: same instant gives the same prompt', () => {
        const now = new Date('2026-11-11T09:05:00.000Z');

        expect(buildTasksAgentPrompt(now)).toBe(buildTasksAgentPrompt(new Date(now.getTime())));
        expect(buildTasksAgentPrompt(now)).not.toBe(
            buildTasksAgentPrompt(new Date('2026-11-12T09:05:00.000Z')),
        );
    });

    it('takes people ids only from the history or the assignment', () => {
        const prompt = buildTasksAgentPrompt(new Date('2026-11-11T09:05:00.000Z'));

        expect(prompt).toContain('departmentIds');
        expect(prompt).toContain('assigneeIds');
        expect(prompt).toMatch(/только из истории диалога или из поручения/);
    });

    it('asks to mention a partial result without revealing hidden tasks', () => {
        const prompt = buildTasksAgentPrompt(new Date('2026-11-11T09:05:00.000Z'));

        expect(prompt).toContain('partial');
        expect(prompt).toMatch(/видны только доступные тебе задачи/);
        expect(prompt).toMatch(/не называй число недоступных/);
    });

    it('asks to report the overall total when it exceeds the shown tasks', () => {
        const prompt = buildTasksAgentPrompt(new Date('2026-11-11T09:05:00.000Z'));

        expect(prompt).toMatch(/total больше числа показанных задач/);
    });
});

describe('buildTasksAgentPrompt: сокращения', () => {
    it('содержит словарь сокращений', () => {
        expect(buildTasksAgentPrompt(new Date('2026-12-02T09:00:00Z'))).toContain(
            ABBREVIATIONS_PROMPT,
        );
    });
});
