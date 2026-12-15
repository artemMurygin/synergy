import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { RenderUnavailableError } from '../../domain/ports/document-renderer.port';
import { DocumentIssue } from '../../domain/verification/document-issue';
import { buildContractDocx } from '../support/ooxml-fixtures';
import { buildE2e, DOCX_TYPE } from '../support/e2e-harness';

const issue = DocumentIssue.of({
    source: 'visual',
    kind: 'clipping',
    page: 1,
    location: null,
    description: 'текст обрезан',
});

async function xlsxWithError(): Promise<Buffer> {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Итог');
    ws.getCell('B2').value = { formula: '1/0', result: { error: '#DIV/0!' } };
    return Buffer.from(await wb.xlsx.writeBuffer());
}

async function xlsxClean(): Promise<Buffer> {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet('Итог').getCell('B2').value = 5;
    return Buffer.from(await wb.xlsx.writeBuffer());
}

const sheet = (
    value: string | number | { formula: string },
): { name: string; header: string[]; rows: (string | number | { formula: string })[][] } => ({
    name: 'Итог',
    header: ['Товар', 'Сумма'],
    rows: [['Стул', value]],
});

describe('специалист по файлам: сквозные сценарии с проверкой', () => {
    it('xlsx с ошибкой формулы: замечание с листом и ячейкой, исправление, повторная проверка, публикация', async () => {
        const s = buildE2e();
        s.rasterizer.setTexts(['таблица']);

        await s.filesTools.xlsx_create.invoke({
            name: 'report.xlsx',
            sheets: [sheet({ formula: '1/0' })],
        });
        const early = await s.filesTools.publish_file.invoke({ name: 'report.xlsx' });
        expect(early).toContain('требует проверки');

        s.renderer.result = { pdf: Buffer.from('PDF'), recalculatedXlsx: await xlsxWithError() };
        const first = await s.filesTools.file_verify.invoke({ name: 'report.xlsx' });
        expect(first).toContain('Итог!B2');
        expect(first).toContain('#DIV/0!');

        await s.filesTools.xlsx_write.invoke({
            name: 'report.xlsx',
            sheet: 'Итог',
            range: 'B2',
            values: [[5]],
        });
        // изменённый после проверки файл снова требует проверки
        expect(await s.filesTools.publish_file.invoke({ name: 'report.xlsx' })).toContain(
            'Файл изменён и требует проверки',
        );

        s.renderer.result = { pdf: Buffer.from('PDF'), recalculatedXlsx: await xlsxClean() };
        const second = await s.filesTools.file_verify.invoke({ name: 'report.xlsx' });
        expect(second).toContain('Проверка пройдена');

        const out = JSON.parse(await s.filesTools.publish_file.invoke({ name: 'report.xlsx' })) as {
            name: string;
        };
        expect(out.name).toBe('report.xlsx');
        expect(s.userFiles.saved).toHaveLength(1);
        expect(s.ctx.attachments.list()).toHaveLength(1);
    });

    it('вложение docx: правка требует проверки, после file_verify публикуется со стилями и колонтитулом', async () => {
        const s = buildE2e();
        s.userFiles.attach('att-1', 'contract.docx', DOCX_TYPE, await buildContractDocx());
        s.rasterizer.setTexts(['договор']);

        await s.filesTools.import_file.invoke({ fileId: 'att-1' });
        const read = JSON.parse(await s.filesTools.docx_read.invoke({ name: 'contract.docx' })) as {
            blocks: unknown[];
        };
        expect(read.blocks.length).toBeGreaterThan(0);

        const edited = JSON.parse(
            await s.filesTools.docx_edit.invoke({
                name: 'contract.docx',
                operations: [{ type: 'set_paragraph_text', paragraph: 1, text: 'Договор аренды' }],
            }),
        ) as { applied: number };
        expect(edited.applied).toBe(1);

        const rejected = await s.filesTools.publish_file.invoke({ name: 'contract.docx' });
        expect(rejected).toContain('Файл изменён и требует проверки');
        expect(s.userFiles.saved).toHaveLength(0);

        expect(await s.filesTools.file_verify.invoke({ name: 'contract.docx' })).toContain(
            'Проверка пройдена',
        );
        await s.filesTools.publish_file.invoke({ name: 'contract.docx' });

        const zip = await JSZip.loadAsync(s.userFiles.saved[0]?.buffer ?? Buffer.alloc(0));
        expect(await zip.file('word/document.xml')?.async('string')).toContain('Договор аренды');
        expect(await zip.file('word/styles.xml')?.async('string')).toContain('Heading1');
        expect(await zip.file('word/header1.xml')?.async('string')).toContain(
            'Колонтитул договора',
        );
    });

    it('недоступный рендер: публикация разрешена с пометкой «внешний вид не проверен»', async () => {
        const s = buildE2e();
        s.renderer.error = new RenderUnavailableError('LibreOffice не найден');

        await s.filesTools.docx_create.invoke({
            name: 'note.docx',
            blocks: [{ type: 'paragraph', runs: [{ text: 'Текст' }] }],
        });
        const report = await s.filesTools.file_verify.invoke({ name: 'note.docx' });
        expect(report).toContain('внешний вид не проверен');
        expect(report).toContain('LibreOffice не найден');

        await s.filesTools.publish_file.invoke({ name: 'note.docx' });
        expect(s.userFiles.saved).toHaveLength(1);
    });

    it('неизменённое вложение публикуется без проверки', async () => {
        const s = buildE2e();
        s.userFiles.attach('att-1', 'contract.docx', DOCX_TYPE, await buildContractDocx());

        await s.filesTools.import_file.invoke({ fileId: 'att-1' });
        const out = JSON.parse(
            await s.filesTools.publish_file.invoke({ name: 'contract.docx' }),
        ) as {
            name: string;
        };

        expect(out.name).toBe('contract.docx');
        expect(s.renderer.calls).toHaveLength(0);
    });

    it('после исчерпания кругов правка запрещена, публикация идёт с оставшимися замечаниями', async () => {
        const s = buildE2e(2);
        s.rasterizer.setTexts(['текст']);
        s.review.issues = [issue];

        await s.filesTools.docx_create.invoke({
            name: 'doc.docx',
            blocks: [{ type: 'paragraph', runs: [{ text: 'Текст' }] }],
        });
        expect(await s.filesTools.file_verify.invoke({ name: 'doc.docx' })).toContain(
            'текст обрезан',
        );
        await s.filesTools.docx_edit.invoke({
            name: 'doc.docx',
            operations: [{ type: 'replace_text', find: 'Текст', replace: 'Иной' }],
        });
        await s.filesTools.file_verify.invoke({ name: 'doc.docx' });

        const blocked = await s.filesTools.docx_edit.invoke({
            name: 'doc.docx',
            operations: [{ type: 'replace_text', find: 'Иной', replace: 'Третий' }],
        });
        expect(blocked).toContain('Лимит кругов проверки');

        const out = JSON.parse(await s.filesTools.publish_file.invoke({ name: 'doc.docx' })) as {
            remainingIssues: string[];
        };
        expect(out.remainingIssues).toHaveLength(1);
        expect(out.remainingIssues[0]).toContain('текст обрезан');
        expect(s.userFiles.saved).toHaveLength(1);
    });
});
