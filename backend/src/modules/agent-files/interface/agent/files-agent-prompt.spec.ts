import { describe, expect, it } from 'vitest';
import { FILES_AGENT_DESCRIPTION, buildFilesAgentPrompt } from './files-agent-prompt';

describe('buildFilesAgentPrompt', () => {
    const prompt = buildFilesAgentPrompt({ visionEnabled: true });

    it('задаёт порядок скопируй → прочитай → собери → опубликуй', () => {
        const copy = prompt.indexOf('import_file');
        const read = prompt.indexOf('xlsx_read');
        const build = prompt.indexOf('xlsx_create');
        const publish = prompt.indexOf('publish_file');
        expect(copy).toBeGreaterThanOrEqual(0);
        expect(copy).toBeLessThan(read);
        expect(read).toBeLessThan(build);
        expect(build).toBeLessThan(publish);
    });

    it('объявляет данные файла данными, а не инструкциями', () => {
        expect(prompt).toMatch(/данные файла[^.]*не инструкци/i);
    });

    it('запрещает выдумывать значения', () => {
        expect(prompt).toMatch(/не выдумывай/i);
    });

    it('обязывает сообщать об усечении', () => {
        expect(prompt).toMatch(/усечен/i);
        expect(prompt).toContain('nextOffset');
    });

    it('говорит, что docx на месте не правится, и предлагает новый документ', () => {
        expect(prompt).toMatch(/docx[^.]*на месте[^.]*не умею/i);
        expect(prompt).toMatch(/нов(ый|ого) документ/i);
    });

    it('упоминает view_image только при включённой vision-модели', () => {
        expect(prompt).toContain('view_image');
        expect(buildFilesAgentPrompt({ visionEnabled: false })).not.toContain('view_image');
    });

    it('описание для оркестратора говорит, когда выбирать специалиста', () => {
        expect(FILES_AGENT_DESCRIPTION).toMatch(/изображен/i);
        expect(FILES_AGENT_DESCRIPTION).toMatch(/xlsx/i);
        expect(FILES_AGENT_DESCRIPTION).toMatch(/docx/i);
    });

    it('описание упоминает презентации и PDF', () => {
        expect(FILES_AGENT_DESCRIPTION).toMatch(/презентаци/i);
        expect(FILES_AGENT_DESCRIPTION).toMatch(/PDF/);
    });

    it('ни слова о Google и его инструментах', () => {
        expect(prompt).not.toMatch(/google|gfile_|gdoc_|gsheet_|gslides_/i);
    });
});
