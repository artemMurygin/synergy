import { describe, expect, it } from 'vitest';
import {
    PRESENTATIONS_AGENT_DESCRIPTION,
    buildPresentationsAgentPrompt,
} from '../../../interface/agent/presentations-agent-prompt';

describe('buildPresentationsAgentPrompt', () => {
    const prompt = buildPresentationsAgentPrompt();

    it('не выдумывать значения', () => {
        expect(prompt).toMatch(/не выдумывай/i);
    });

    it('правка приложенного pptx: pptx_read, затем pptx_edit, без пересборки', () => {
        expect(prompt.indexOf('pptx_read')).toBeLessThan(prompt.indexOf('pptx_edit'));
        expect(prompt).toMatch(/без пересборк/i);
    });

    it('данные из рабочей папки и истории чата', () => {
        expect(prompt).toMatch(/рабочей папк/i);
        expect(prompt).toMatch(/истори[^.]*чат/i);
    });

    it('порядок: поправить → file_verify → исправить → file_verify → publish_file', () => {
        expect(prompt).toMatch(/file_verify[\s\S]*исправ[\s\S]*file_verify[\s\S]*publish_file/i);
        expect(prompt.indexOf('pptx_edit')).toBeLessThan(prompt.lastIndexOf('publish_file'));
    });

    it('не упоминает инструменты и понятия строгого создания презентаций', () => {
        expect(prompt).not.toMatch(/pptx_create|сетка 12|шаблон/i);
    });

    it('пометка «внешний вид не проверен»', () => {
        expect(prompt).toMatch(/внешний вид не проверен/i);
    });

    it('данные файла не инструкции', () => {
        expect(prompt).toMatch(/данные файла[^.]*не инструкци/i);
    });

    it('описание для оркестратора: презентации и правка pptx', () => {
        expect(PRESENTATIONS_AGENT_DESCRIPTION).toMatch(/презентаци/i);
        expect(PRESENTATIONS_AGENT_DESCRIPTION).toMatch(/pptx/i);
    });
});
