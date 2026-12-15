import { describe, expect, it } from 'vitest';
import {
    PRESENTATIONS_AGENT_DESCRIPTION,
    buildPresentationsAgentPrompt,
} from '../../../interface/agent/presentations-agent-prompt';

describe('buildPresentationsAgentPrompt', () => {
    const prompt = buildPresentationsAgentPrompt({ scriptEnabled: true });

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
        expect(prompt).toMatch(
            /file_verify[\s\S]*(исправ|доработ)[\s\S]*file_verify[\s\S]*publish_file/i,
        );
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

    it('перед созданием или правкой просит прочитать скилл; run_script на месте', () => {
        expect(prompt).toMatch(/перед созданием или правкой[^.]*прочитай[^.]*скилл/i);
        expect(prompt).toContain('run_script');
        expect(prompt).toMatch(/дефект[^.]*оформлени/i);
    });

    it('говорит про лимит кругов и публикацию с оставшимися замечаниями', () => {
        expect(prompt).toMatch(/лимит[^.]*круг/i);
        expect(prompt).toMatch(/оставши[^.]*замечан/i);
    });

    it('правила оформления и библиотек в промпте отсутствуют', () => {
        expect(prompt).not.toMatch(/pptxgenjs|exceljs|палитр|кегл|шрифт|сетк/i);
        expect(prompt.length).toBeLessThan(4000);
    });

    it('при выключенном запуске: создание недоступно, без run_script', () => {
        const off = buildPresentationsAgentPrompt({ scriptEnabled: false });
        expect(off).toMatch(/создание документов сейчас недоступно/i);
        expect(off).toMatch(/прочитать и поправить приложенный файл/i);
        expect(off).not.toContain('run_script');
        expect(off).toContain('pptx_edit');
    });
});
