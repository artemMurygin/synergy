import JSZip from 'jszip';
import { afterEach, describe, expect, it } from 'vitest';
import { DesignAssessment } from '../../domain/verification/design-assessment';
import { OoxmlPackageValidator } from '../../infrastructure/ooxml-package-validator';
import { DocumentSkills } from '../../interface/agent/document-skills';
import { buildFilesAgentPrompt } from '../../interface/agent/files-agent-prompt';
import { buildPresentationsAgentPrompt } from '../../interface/agent/presentations-agent-prompt';
import { buildContractDocx } from '../support/ooxml-fixtures';
import { buildE2e, DOCX_TYPE, PPTX_TYPE } from '../support/e2e-harness';

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const scores = (expressiveness: number): DesignAssessment =>
    DesignAssessment.of({
        scores: {
            hierarchy: 5,
            readability: 5,
            spacing: 5,
            consistency: 5,
            expressiveness,
            fitness: 5,
        },
        recommendations: [],
    });

const deckScript = (title: string): string => `
const PptxGenJS = require('pptxgenjs');
const pptx = new PptxGenJS();
const slide = pptx.addSlide();
slide.addText(${JSON.stringify(title)}, { x: 1, y: 1, w: 8, h: 1, fontSize: 32 });
pptx.writeFile({ fileName: 'deck.pptx' }).then(() => console.log('ok'));
`;

const xlsxScript = `
const ExcelJS = require('exceljs');
(async () => {
  const wb = new ExcelJS.Workbook();
  wb.addWorksheet('Итог').getCell('A1').value = 'Сумма';
  await wb.xlsx.writeFile('report.xlsx');
  console.log('ok');
})();
`;

/** `run_script` есть только при включённом запуске: в сценариях со скриптами он обязан быть. */
async function runScript(
    tools: { run_script?: { invoke(input: { code: string }): Promise<unknown> } },
    code: string,
): Promise<string> {
    if (tools.run_script === undefined) throw new Error('run_script не зарегистрирован');
    return String(await tools.run_script.invoke({ code }));
}

const cleanups: (() => void)[] = [];
afterEach(() => {
    while (cleanups.length > 0) cleanups.pop()?.();
});

function scripted(options: Parameters<typeof buildE2e>[0] = {}): ReturnType<typeof buildE2e> {
    const s = buildE2e({ scripts: true, ...(typeof options === 'object' ? options : {}) });
    cleanups.push(s.cleanup);
    return s;
}

describe('сквозные сценарии со скриптами (настоящий NodeScriptRunner)', () => {
    it('презентации: run_script -> отказ публикации -> оценка «выразительность 2» -> доработка -> принято -> публикация', async () => {
        const s = scripted();
        s.rasterizer.setTexts(['слайд 1']);

        const run = await runScript(s.presentationTools, deckScript('Версия 1'));
        expect(run).toContain('exitCode: 0');
        expect(run).toContain('created: deck.pptx');

        expect(await s.presentationTools.publish_file.invoke({ name: 'deck.pptx' })).toContain(
            'требует проверки',
        );

        s.review.design = scores(2);
        const weak = await s.presentationTools.file_verify.invoke({ name: 'deck.pptx' });
        expect(weak).toContain('Есть замечания по оформлению');
        expect(weak).toContain('expressiveness');
        expect(weak).toContain('Итог оформления: 2');

        const rework = await runScript(s.presentationTools, deckScript('Версия 2'));
        expect(rework).toContain('modified: deck.pptx');

        s.review.design = scores(5);
        expect(await s.presentationTools.file_verify.invoke({ name: 'deck.pptx' })).toContain(
            'Проверка пройдена',
        );
        const out = JSON.parse(
            await s.presentationTools.publish_file.invoke({ name: 'deck.pptx' }),
        ) as { name: string; mediaType: string };
        expect(out).toMatchObject({ name: 'deck.pptx', mediaType: PPTX_TYPE });
        expect(s.ctx.attachments.list().map((a) => a.name)).toEqual(['deck.pptx']);
        const zip = await JSZip.loadAsync(s.userFiles.saved[0]?.buffer ?? Buffer.alloc(0));
        expect(await zip.file('ppt/slides/slide1.xml')?.async('string')).toContain('Версия 2');
    });

    it('скрипт подключает synergy-brand, ставит логотип на титул; запись в каталог бренда запрещена', async () => {
        const s = scripted();
        const code = `
const PptxGenJS = require('pptxgenjs');
const fs = require('node:fs');
const brand = require('synergy-brand');
const pptx = new PptxGenJS();
const slide = pptx.addSlide();
slide.addImage({ path: brand.assets.logo, x: 0.5, y: 0.5, w: 2, h: 0.6 });
slide.addText('Титул', { x: 1, y: 2, w: 8, h: 1, fontSize: 32 });
try {
  fs.writeFileSync(brand.assets.logo, 'x');
  console.log('WRITE_ALLOWED');
} catch (e) {
  console.log('WRITE_DENIED ' + e.code);
}
pptx.writeFile({ fileName: 'brand.pptx' }).then(() => console.log('ok'));
`;
        const run = await runScript(s.presentationTools, code);
        expect(run).toContain('exitCode: 0');
        expect(run).toContain('created: brand.pptx');
        expect(run).not.toContain('logo.png');
        expect(run).toContain('WRITE_DENIED ERR_ACCESS_DENIED');
        expect(run).not.toContain('WRITE_ALLOWED');
    });

    it('файлы: run_script создаёт xlsx, проверка и публикация', async () => {
        const s = scripted();
        s.rasterizer.setTexts(['таблица']);

        expect(await runScript(s.filesTools, xlsxScript)).toContain('created: report.xlsx');
        expect(await s.filesTools.file_verify.invoke({ name: 'report.xlsx' })).toContain(
            'Проверка пройдена',
        );
        const out = JSON.parse(await s.filesTools.publish_file.invoke({ name: 'report.xlsx' })) as {
            name: string;
            mediaType: string;
        };
        expect(out).toMatchObject({ name: 'report.xlsx', mediaType: XLSX_TYPE });
        expect(s.userFiles.saved).toHaveLength(1);
    });

    it('скрипт создал каталог и превысил лимит папки: откат, созданное удалено', async () => {
        const s = scripted({ maxFiles: 2 });
        const code = `
const fs = require('node:fs');
fs.mkdirSync('sub');
for (const n of ['a.txt', 'b.txt', 'c.txt']) fs.writeFileSync(n, 'x');
`;
        const text = await runScript(s.filesTools, code);
        expect(text).toContain('rolledBack: да');
        expect(text).toContain('превышен лимит рабочей папки');
        expect(text).toContain('created: -');
        expect(text).toContain('sub (');
        const listed = await s.filesTools.list_workspace.invoke({});
        expect(listed).not.toContain('a.txt');
        expect(listed).not.toContain('sub');
    });

    it('файл со сломанной связью: дефект «файл повреждён», рендер не выполняется', async () => {
        const s = scripted({ validator: new OoxmlPackageValidator() });
        s.rasterizer.setTexts(['слайд']);
        const code = `
const JSZip = require('jszip');
const fs = require('node:fs');
(async () => {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>');
  zip.file('_rels/.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="x" Target="ppt/presentation.xml"/></Relationships>');
  fs.writeFileSync('broken.pptx', await zip.generateAsync({ type: 'nodebuffer' }));
})();
`;
        await runScript(s.presentationTools, code);
        const report = await s.presentationTools.file_verify.invoke({ name: 'broken.pptx' });
        expect(report).toContain('файл повреждён');
        expect(s.renderer.calls).toHaveLength(0);
        expect(await s.presentationTools.publish_file.invoke({ name: 'broken.pptx' })).toContain(
            'файл повреждён',
        );
        expect(s.userFiles.saved).toHaveLength(0);
    });

    it('программная ошибка двойника модели: общий текст, публикация отклонена', async () => {
        const s = scripted();
        s.rasterizer.setTexts(['слайд']);
        await runScript(s.presentationTools, deckScript('Версия 1'));
        s.review.error = new Error('TypeError: secret internal detail');

        const report = await s.presentationTools.file_verify.invoke({ name: 'deck.pptx' });
        expect(report).toContain('внутренней ошибки');
        expect(report).not.toContain('secret internal detail');
        expect(await s.presentationTools.publish_file.invoke({ name: 'deck.pptx' })).toContain(
            'требует проверки',
        );
        expect(s.userFiles.saved).toHaveLength(0);
    });
});

describe('сквозной сценарий при scriptExecution.enabled: false', () => {
    it('нет run_script и /scripts, промпты говорят о недоступности, docx_edit и публикация вложения работают', async () => {
        const s = buildE2e({ scripts: false });
        expect('run_script' in s.filesTools).toBe(false);
        expect('run_script' in s.presentationTools).toBe(false);
        expect(DocumentSkills.sourcesFor('files', false)).toEqual(['/files', '/brand']);
        expect(DocumentSkills.sourcesFor('presentations', false)).toEqual([
            '/presentations',
            '/brand',
        ]);
        for (const prompt of [
            buildFilesAgentPrompt({ visionEnabled: false, scriptEnabled: false }),
            buildPresentationsAgentPrompt({ scriptEnabled: false }),
        ]) {
            expect(prompt).toContain('Создание документов сейчас недоступно');
            expect(prompt).not.toContain('run_script');
        }

        s.userFiles.attach('att-1', 'contract.docx', DOCX_TYPE, await buildContractDocx());
        s.rasterizer.setTexts(['договор']);
        await s.filesTools.import_file.invoke({ fileId: 'att-1' });
        const edited = JSON.parse(
            await s.filesTools.docx_edit.invoke({
                name: 'contract.docx',
                operations: [{ type: 'set_paragraph_text', paragraph: 1, text: 'Договор аренды' }],
            }),
        ) as { applied: number };
        expect(edited.applied).toBe(1);
        await s.filesTools.file_verify.invoke({ name: 'contract.docx' });
        await s.filesTools.publish_file.invoke({ name: 'contract.docx' });
        expect(s.userFiles.saved).toHaveLength(1);

        s.userFiles.attach('att-2', 'other.docx', DOCX_TYPE, await buildContractDocx());
        await s.filesTools.import_file.invoke({ fileId: 'att-2' });
        const out = JSON.parse(await s.filesTools.publish_file.invoke({ name: 'other.docx' })) as {
            name: string;
        };
        expect(out.name).toBe('other.docx');
    });
});
