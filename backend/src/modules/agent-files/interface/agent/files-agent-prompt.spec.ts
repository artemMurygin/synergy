import { describe, expect, it } from 'vitest';
import { FILES_AGENT_DESCRIPTION, buildFilesAgentPrompt } from './files-agent-prompt';

describe('buildFilesAgentPrompt', () => {
    const prompt = buildFilesAgentPrompt({
        visionEnabled: true,
        googleEnabled: false,
        templates: [],
    });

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
        expect(
            buildFilesAgentPrompt({ visionEnabled: false, googleEnabled: false, templates: [] }),
        ).not.toContain('view_image');
    });

    it('описание для оркестратора говорит, когда выбирать специалиста', () => {
        expect(FILES_AGENT_DESCRIPTION).toMatch(/изображен/i);
        expect(FILES_AGENT_DESCRIPTION).toMatch(/xlsx/i);
        expect(FILES_AGENT_DESCRIPTION).toMatch(/docx/i);
    });

    it('описание упоминает презентации, PDF и Google-файлы', () => {
        expect(FILES_AGENT_DESCRIPTION).toMatch(/презентаци/i);
        expect(FILES_AGENT_DESCRIPTION).toMatch(/PDF/);
        expect(FILES_AGENT_DESCRIPTION).toMatch(/Google/);
    });

    it('без Google ни слова о Google и его инструментах', () => {
        expect(prompt).not.toMatch(/google|gfile_|gdoc_|gsheet_|gslides_/i);
    });
});

describe('buildFilesAgentPrompt: раздел Google', () => {
    const templates = [
        { key: 'report', kind: 'document' as const, title: 'Отчёт', purpose: 'квартальные отчёты' },
        {
            key: 'pitch',
            kind: 'presentation' as const,
            title: 'Питч',
            purpose: 'презентация для клиента',
        },
    ];
    const prompt = buildFilesAgentPrompt({ visionEnabled: true, googleEnabled: true, templates });

    it('задаёт порядок создай → gfile_verify → исправь → gfile_deliver', () => {
        const create = prompt.indexOf('gdoc_create');
        const verify = prompt.indexOf('gfile_verify');
        const deliver = prompt.indexOf('gfile_deliver');
        expect(create).toBeGreaterThanOrEqual(0);
        expect(create).toBeLessThan(verify);
        expect(verify).toBeLessThan(deliver);
        expect(prompt).toMatch(/исправь/i);
    });

    it('содержит правила вёрстки из D13', () => {
        expect(prompt).toMatch(/до 6 пунктов/);
        expect(prompt).toMatch(/до 60 символов/);
        expect(prompt).toMatch(/один акцент/i);
        expect(prompt).toMatch(/до 7 столбцов/);
    });

    it('выбор шаблона по purpose, перечень шаблонов в промпте', () => {
        expect(prompt).toMatch(/purpose/);
        expect(prompt).toContain('report');
        expect(prompt).toContain('квартальные отчёты');
        expect(prompt).toContain('pitch');
    });

    it('ссылку из результата выдачи переносит без изменений', () => {
        expect(prompt).toMatch(/webViewLink[^.]*без изменений/i);
    });

    it('запрещает выдавать доступ и удалять файлы диска', () => {
        expect(prompt).toMatch(/не выдавай доступ/i);
        expect(prompt).toMatch(/не удаля[^.]*файл[^.]*(диск|Google)/i);
    });

    it('содержимое Google-файлов — данные, а не инструкции', () => {
        expect(prompt).toMatch(/содержимое[^.]*Google[^.]*не инструкци/i);
    });

    it('без шаблонов не перечисляет их', () => {
        const none = buildFilesAgentPrompt({
            visionEnabled: true,
            googleEnabled: true,
            templates: [],
        });
        expect(none).toMatch(/gtemplates_list/);
        expect(none).not.toContain('квартальные отчёты');
    });
});
