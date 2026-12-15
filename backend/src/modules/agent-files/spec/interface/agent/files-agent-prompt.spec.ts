import { describe, expect, it } from 'vitest';
import {
    FILES_AGENT_DESCRIPTION,
    buildFilesAgentPrompt,
} from '../../../interface/agent/files-agent-prompt';

describe('buildFilesAgentPrompt', () => {
    const prompt = buildFilesAgentPrompt({ visionEnabled: true });

    it('задаёт порядок скопируй → прочитай → поправь → опубликуй', () => {
        const copy = prompt.indexOf('import_file');
        const read = prompt.indexOf('xlsx_read');
        const edit = prompt.indexOf('docx_edit');
        const publish = prompt.lastIndexOf('publish_file');
        expect(copy).toBeGreaterThanOrEqual(0);
        expect(copy).toBeLessThan(read);
        expect(read).toBeLessThan(edit);
        expect(edit).toBeLessThan(publish);
    });

    it('не упоминает инструменты строгого создания документов', () => {
        expect(prompt).not.toMatch(
            /xlsx_create|xlsx_write|xlsx_sheet_add|xlsx_sheet_remove|docx_create|pptx_create/,
        );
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

    it('задаёт порядок поправить → file_verify → исправить → file_verify → publish_file', () => {
        expect(prompt).toMatch(/file_verify[\s\S]*исправ[\s\S]*file_verify[\s\S]*publish_file/i);
        const edit = prompt.indexOf('docx_edit');
        const verify = prompt.indexOf('file_verify');
        const publish = prompt.indexOf('publish_file');
        expect(edit).toBeLessThan(verify);
        expect(verify).toBeLessThan(publish);
    });

    it('говорит про лимит кругов и публикацию с оставшимися замечаниями', () => {
        expect(prompt).toMatch(/лимит[^.]*круг/i);
        expect(prompt).toMatch(/оставши[^.]*замечан/i);
    });

    it('требует пометки «внешний вид не проверен», если визуальная оценка не выполнена', () => {
        expect(prompt).toMatch(/внешний вид не проверен/i);
    });

    it('правка приложенного docx: docx_read, затем docx_edit с сохранением оформления', () => {
        expect(prompt.indexOf('docx_read')).toBeLessThan(prompt.indexOf('docx_edit'));
        expect(prompt).toMatch(/сохран[^.]*оформлени/i);
        expect(prompt).toMatch(/смешанн[^.]*оформлени/i);
        expect(prompt).not.toMatch(/на месте[^.]*не умею/i);
    });

    it('презентации не его зона: их собирает и правит специалист по презентациям', () => {
        expect(prompt).toMatch(/презентаци[^.]*специалист[^.]*презентаци/i);
        expect(prompt).not.toContain('pptx_create');
        expect(prompt).not.toContain('pptx_edit');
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

    it('описание не берёт сборку презентаций на себя', () => {
        expect(FILES_AGENT_DESCRIPTION).not.toMatch(/готовит презентации/i);
        expect(FILES_AGENT_DESCRIPTION).toMatch(/правит docx/i);
    });

    it('ни слова о Google и его инструментах', () => {
        expect(prompt).not.toMatch(/google|gfile_|gdoc_|gsheet_|gslides_/i);
    });
});
