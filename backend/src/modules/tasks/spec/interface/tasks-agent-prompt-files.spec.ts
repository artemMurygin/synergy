import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TASKS_AGENT_SKILLS_DIR } from '../../interface/agent/tasks-agent-skills';
import { buildTasksAgentPrompt } from '../../interface/agent/tasks-agent-prompt';

const prompt = buildTasksAgentPrompt(new Date('2026-11-11T09:05:00.000Z'));
const skill = readFileSync(join(TASKS_AGENT_SKILLS_DIR, 'task-creation', 'SKILL.md'), 'utf8');

describe.each([
    ['prompt', prompt],
    ['skill task-creation', skill],
])('%s: files from the chat', (_name, text) => {
    it('names the attach_files_to_task tool', () => {
        expect(text).toContain('attach_files_to_task');
    });

    it('says where to take fileId: [Вложения] blocks and «id=…» lines', () => {
        expect(text).toContain('[Вложения]');
        expect(text).toMatch(/id=/);
        expect(text).toContain('fileIds');
    });

    it('calls attach_files_to_task only after showing the task and files and an explicit confirmation', () => {
        expect(text).toMatch(/только после[^.]*(показ|подтвержден)/i);
        expect(text).toMatch(/явного подтверждения/i);
    });

    it('forbids deleting and replacing attachments and sends the user to the app', () => {
        expect(text).toMatch(/удал[^.]*замен|замен[^.]*удал/i);
        expect(text).toMatch(/в приложении/i);
    });
});

describe('skill task-creation: files in the card', () => {
    it('lists files in the card and treats a file set change as a new card', () => {
        expect(skill).toMatch(/Файлы:/);
        expect(skill).toMatch(/набор[а-я]* файлов[^.]*нов[а-я]+ карточ/i);
    });

    it('reports unattached files in the result with the reason', () => {
        expect(skill).toMatch(/attachments/);
        expect(skill).toMatch(/не прикреплён[^.]*причин|причин[^.]*не прикреплён/i);
    });
});

describe('prompt: files in the card', () => {
    it('mentions that unattached files are reported with the reason', () => {
        expect(prompt).toMatch(/не прикреп[^.]*причин/i);
    });

    it('no longer says that adding attachments is impossible', () => {
        expect(prompt).not.toMatch(/добавлять, менять и удалять вложения/);
    });
});
