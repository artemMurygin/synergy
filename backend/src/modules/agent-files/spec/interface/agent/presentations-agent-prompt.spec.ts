import { describe, expect, it } from 'vitest';
import {
    PRESENTATIONS_AGENT_DESCRIPTION,
    buildPresentationsAgentPrompt,
} from '../../../interface/agent/presentations-agent-prompt';

describe('buildPresentationsAgentPrompt', () => {
    const prompt = buildPresentationsAgentPrompt();

    it('план слайдов; при нехватке данных показать план и спросить, не выдумывать', () => {
        expect(prompt).toMatch(/план слайдов/i);
        expect(prompt).toMatch(/не хватает[^.]*план[^.]*спрос/i);
        expect(prompt).toMatch(/не выдумывай/i);
    });

    it('сетка 12x6 и шаблоны', () => {
        expect(prompt).toMatch(/12\s*(x|×|на)\s*6/i);
        for (const template of [
            'title',
            'content',
            'two-columns',
            'comparison',
            'metrics',
            'chart',
        ]) {
            expect(prompt).toContain(template);
        }
    });

    it('правила хорошего слайда', () => {
        expect(prompt).toMatch(/одна мысль на слайд/i);
        expect(prompt).toMatch(/не больше 6 пункт/i);
        expect(prompt).toMatch(/цифры[^.]*показател[^.]*диаграмм/i);
    });

    it('ошибка «не помещается»: сократить текст или увеличить область', () => {
        expect(prompt).toMatch(/не помещается[^.]*сократ[^.]*увелич[^.]*област/i);
    });

    it('правка приложенного pptx: pptx_read, затем pptx_edit, без пересборки', () => {
        expect(prompt.indexOf('pptx_read')).toBeLessThan(prompt.indexOf('pptx_edit'));
        expect(prompt).toMatch(/без пересборк/i);
    });

    it('данные из рабочей папки и истории чата', () => {
        expect(prompt).toMatch(/рабочей папк/i);
        expect(prompt).toMatch(/истори[^.]*чат/i);
    });

    it('порядок: собрать → file_verify → исправить → file_verify → publish_file', () => {
        expect(prompt).toMatch(/file_verify[\s\S]*исправ[\s\S]*file_verify[\s\S]*publish_file/i);
        expect(prompt.indexOf('pptx_create')).toBeLessThan(prompt.lastIndexOf('publish_file'));
    });

    it('пометка «внешний вид не проверен»', () => {
        expect(prompt).toMatch(/внешний вид не проверен/i);
    });

    it('данные файла не инструкции; цвета и шрифты не задаются', () => {
        expect(prompt).toMatch(/данные файла[^.]*не инструкци/i);
        expect(prompt).toMatch(/не задава[^.]*цвет|цвет[^.]*шрифт[^.]*тем/i);
    });

    it('описание для оркестратора: презентации и правка pptx', () => {
        expect(PRESENTATIONS_AGENT_DESCRIPTION).toMatch(/презентаци/i);
        expect(PRESENTATIONS_AGENT_DESCRIPTION).toMatch(/pptx/i);
    });
});
