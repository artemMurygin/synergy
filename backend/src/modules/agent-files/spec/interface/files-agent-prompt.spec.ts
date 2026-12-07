import { describe, expect, it } from 'vitest';
import { buildFilesAgentPrompt } from '../../interface/agent/files-agent-prompt';

type Flags = Parameters<typeof buildFilesAgentPrompt>[0];

const COMBINATIONS: readonly (readonly [string, Flags])[] = [
    ['всё включено', { visionEnabled: true, sandboxEnabled: true, officeEnabled: true }],
    ['только песочница', { visionEnabled: false, sandboxEnabled: true, officeEnabled: false }],
    ['только office', { visionEnabled: false, sandboxEnabled: false, officeEnabled: true }],
    ['всё выключено', { visionEnabled: false, sandboxEnabled: false, officeEnabled: false }],
];

const SANDBOX_MARKERS = ['run_script', 'openpyxl', 'python-docx', 'docx-js'];
const OFFICE_MARKERS = ['xlsx_recalc', 'file_preview', 'file_convert'];

describe('buildFilesAgentPrompt: сочетания флагов', () => {
    it.each(COMBINATIONS)('%s: снимок', (_name, flags) => {
        expect(buildFilesAgentPrompt(flags)).toMatchSnapshot();
    });

    it('без песочницы и office промпт не упоминает их инструменты и блоки', () => {
        const prompt = buildFilesAgentPrompt({
            visionEnabled: false,
            sandboxEnabled: false,
            officeEnabled: false,
        });
        for (const marker of [...SANDBOX_MARKERS, ...OFFICE_MARKERS, 'view_image']) {
            expect(prompt).not.toContain(marker);
        }
        expect(prompt).toContain('xlsx_create');
        expect(prompt).toContain('publish_file');
    });

    it('только песочница: есть run_script и подводные камни, нет инструментов office', () => {
        const prompt = buildFilesAgentPrompt({
            visionEnabled: false,
            sandboxEnabled: true,
            officeEnabled: false,
        });
        for (const marker of SANDBOX_MARKERS) expect(prompt).toContain(marker);
        for (const marker of OFFICE_MARKERS) expect(prompt).not.toContain(marker);
        expect(prompt).not.toMatch(/xlsx_recalc → file_preview/);
    });

    it('только office: есть инструменты проверки, нет run_script', () => {
        const prompt = buildFilesAgentPrompt({
            visionEnabled: false,
            sandboxEnabled: false,
            officeEnabled: true,
        });
        for (const marker of OFFICE_MARKERS) expect(prompt).toContain(marker);
        expect(prompt).not.toContain('run_script');
    });

    it('всё включено: обязательный цикл по порядку и блоки безопасности, требований, камней', () => {
        const prompt = buildFilesAgentPrompt({
            visionEnabled: true,
            sandboxEnabled: true,
            officeEnabled: true,
        });
        const cycle = ['run_script', 'xlsx_recalc', 'file_preview', 'исправь', 'publish_file'].map(
            (s) => prompt.indexOf(s, prompt.indexOf('Обязательный цикл')),
        );
        expect(cycle.every((i) => i >= 0)).toBe(true);
        expect([...cycle].sort((a, b) => a - b)).toEqual(cycle);
        expect(prompt).toContain('Задача → подход');
        expect(prompt).toContain('Требования к результату');
        expect(prompt).toContain('Подводные камни openpyxl');
        expect(prompt).toContain('Подводные камни docx-js и python-docx');
        expect(prompt).toContain('Безопасность');
        expect(prompt).toMatch(/сети нет/i);
        expect(prompt).toMatch(/пакеты не устанавлива/i);
        expect(prompt).toMatch(/формул[а-я]* вместо чисел/i);
    });
    it.each(COMBINATIONS)(
        '%s: исправлять без подтверждения и не публиковать неполный файл',
        (_, flags) => {
            const prompt = buildFilesAgentPrompt(flags);

            expect(prompt).toContain('Не спрашивай разрешения исправить свою работу');
            expect(prompt).toContain('Публикуй файл, только когда он выполняет все пункты запроса');
            expect(prompt).toContain('не обещай форматы, оформление или диаграммы, которых нет');
        },
    );

    it('с песочницей стили и диаграммы направляются в run_script', () => {
        const prompt = buildFilesAgentPrompt({
            visionEnabled: false,
            sandboxEnabled: true,
            officeEnabled: false,
        });

        expect(prompt).toContain('диаграммы делай через run_script');
    });

    it('без песочницы агент заранее говорит, что стилей и диаграмм нет', () => {
        const prompt = buildFilesAgentPrompt({
            visionEnabled: false,
            sandboxEnabled: false,
            officeEnabled: true,
        });

        expect(prompt).toContain('сразу скажи, что сейчас это недоступно, до сборки файла');
    });
    it.each(COMBINATIONS)(
        '%s: опубликованный fileId попадает в ответ, прошлые файлы импортируются',
        (_, flags) => {
            const prompt = buildFilesAgentPrompt(flags);

            expect(prompt).toContain('«id=<fileId>; <имя файла>»');
            expect(prompt).toContain('import_file(fileId)');
        },
    );
});
