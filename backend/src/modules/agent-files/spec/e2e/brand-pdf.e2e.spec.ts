import { afterEach, describe, expect, it } from 'vitest';
import { DesignAssessment } from '../../domain/verification/design-assessment';
import { buildE2e } from '../support/e2e-harness';

const good = DesignAssessment.of({
    scores: {
        hierarchy: 5,
        readability: 5,
        spacing: 5,
        consistency: 5,
        expressiveness: 5,
        fitness: 5,
    },
    recommendations: [],
});

const a4Script = (title: string): string => `
const PptxGenJS = require('pptxgenjs');
const brand = require('synergy-brand');
const pres = brand.setupPresentation(new PptxGenJS(), 'a4');
const slide = pres.addSlide({ masterName: brand.masters.A4_COVER });
slide.addText(${JSON.stringify(title)}, { placeholder: 'title' });
pres.writeFile({ fileName: 'brief.pptx' }).then(() => console.log('ok'));
`;

const pdfScript = `
require('node:fs').writeFileSync('fake.pdf', Buffer.from('%PDF-1.4 fake'));
console.log('ok');
`;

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

function scripted(): ReturnType<typeof buildE2e> {
    const s = buildE2e({ scripts: true });
    cleanups.push(s.cleanup);
    s.rasterizer.setTexts(['страница 1']);
    s.review.design = good;
    return s;
}

describe('фирменный стиль и экспорт в PDF (настоящий NodeScriptRunner)', () => {
    it('A4_COVER -> file_verify -> export_pdf -> publish_file: PDF прикладывается к ответу', async () => {
        const s = scripted();
        const run = await runScript(s.presentationTools, a4Script('Бриф'));
        expect(run).toContain('exitCode: 0');
        expect(run).toContain('created: brief.pptx');

        expect(await s.presentationTools.file_verify.invoke({ name: 'brief.pptx' })).toContain(
            'Проверка пройдена',
        );
        const exported = await s.presentationTools.export_pdf.invoke({ name: 'brief.pptx' });
        expect(exported).toContain('brief.pdf');

        const out = JSON.parse(
            await s.presentationTools.publish_file.invoke({ name: 'brief.pdf' }),
        ) as {
            name: string;
            mediaType: string;
        };
        expect(out).toMatchObject({ name: 'brief.pdf', mediaType: 'application/pdf' });
        expect(s.ctx.attachments.list().map((a) => a.name)).toEqual(['brief.pdf']);
        expect(s.userFiles.saved).toHaveLength(1);
    });

    it('PDF, записанный скриптом, публикация отклоняет', async () => {
        const s = scripted();
        await runScript(s.presentationTools, pdfScript);
        const text = await s.presentationTools.publish_file.invoke({ name: 'fake.pdf' });
        expect(text).toContain('PDF нужно получить экспортом из проверенного файла');
        expect(s.userFiles.saved).toHaveLength(0);
    });

    it('экспорт изменённого после проверки pptx отклоняется', async () => {
        const s = scripted();
        await runScript(s.presentationTools, a4Script('Версия 1'));
        await s.presentationTools.file_verify.invoke({ name: 'brief.pptx' });
        await runScript(s.presentationTools, a4Script('Версия 2'));

        const text = await s.presentationTools.export_pdf.invoke({ name: 'brief.pptx' });
        expect(text).toContain('требует проверки');
        expect(s.renderer.calls.filter((c) => c.fileName.endsWith('.pdf'))).toHaveLength(0);
        expect(await s.presentationTools.list_workspace.invoke({})).not.toContain('brief.pdf');
    });
});
