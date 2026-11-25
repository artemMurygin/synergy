import { join } from 'node:path';
import PDFDocument from 'pdfkit';
import type { EssayCheck } from '../../domain/essay-check';
import type { EvaluationItem } from '../../domain/essay-check-result';
import type { EssayReportRenderer } from '../../domain/ports/essay-report-renderer.port';

const FONT_DIR = join(__dirname, 'assets', 'fonts');
const REGULAR = join(FONT_DIR, 'PTSans-Regular.ttf');
const BOLD = join(FONT_DIR, 'PTSans-Bold.ttf');

const MARGIN = 50;
const CELL_PAD = 5;
const DISCLAIMER = 'Предварительная оценка ИИ. Не заменяет проверку экспертом';
const MSK_FORMAT = new Intl.DateTimeFormat('ru-RU', {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone: 'Europe/Moscow',
});

type Doc = InstanceType<typeof PDFDocument>;

/** Renders an essay check report to PDF on the fly (PT Sans embedded, table drawn manually). */
export class PdfkitEssayReportRenderer implements EssayReportRenderer {
    render(input: { check: EssayCheck; generatedAt: Date }): Promise<Buffer> {
        const { check, generatedAt } = input;
        const result = check.result;
        if (!result) {
            return Promise.reject(new Error('Cannot render a report for a check without result'));
        }

        return new Promise<Buffer>((resolve, reject) => {
            const doc = new PDFDocument({
                size: 'A4',
                margin: MARGIN,
                info: { Title: 'Результат проверки итогового сочинения' },
            });
            const chunks: Buffer[] = [];
            doc.on('data', (chunk: Buffer) => chunks.push(chunk));
            doc.on('end', () => {
                resolve(Buffer.concat(chunks));
            });
            doc.on('error', reject);

            try {
                doc.registerFont('regular', REGULAR);
                doc.registerFont('bold', BOLD);

                doc.font('bold')
                    .fontSize(18)
                    .text('Результат проверки итогового сочинения', { paragraphGap: 6 });
                doc.font('regular')
                    .fontSize(10)
                    .fillColor('#555555')
                    .text(`Дата: ${MSK_FORMAT.format(generatedAt)}`);
                doc.fillColor('#000000').fontSize(11).text(`Тема: ${check.topic.value}`, {
                    paragraphGap: 8,
                });

                doc.font('bold').fontSize(14).text(`Итог: ${result.verdict}`, { paragraphGap: 4 });
                doc.font('regular')
                    .fontSize(10)
                    .text(`Объём: ${String(result.wordCount)} сл.`, { paragraphGap: 8 });

                this.heading(doc, 'Требование');
                this.table(doc, [result.requirement]);
                this.heading(doc, 'Критерии');
                this.table(doc, result.criteria);

                this.heading(doc, 'Краткий итог');
                doc.font('regular').fontSize(10).text(result.summary, { paragraphGap: 6 });

                if (result.recommendations.length > 0) {
                    this.heading(doc, 'Рекомендации');
                    result.recommendations.forEach((rec, i) => {
                        doc.font('regular')
                            .fontSize(10)
                            .text(`${String(i + 1)}. ${rec}`, { paragraphGap: 2 });
                    });
                    doc.moveDown(0.5);
                }

                this.heading(doc, 'Текст сочинения');
                doc.font('regular').fontSize(10).text(check.essay.value, { paragraphGap: 8 });

                doc.moveDown(0.5);
                doc.font('bold').fontSize(10).fillColor('#444444').text(DISCLAIMER);

                doc.end();
            } catch (err) {
                reject(err instanceof Error ? err : new Error(String(err)));
            }
        });
    }

    private heading(doc: Doc, title: string): void {
        if (doc.y > doc.page.height - doc.page.margins.bottom - 60) doc.addPage();
        doc.moveDown(0.4);
        doc.font('bold').fontSize(13).fillColor('#000000').text(title, { paragraphGap: 4 });
    }

    private table(doc: Doc, items: readonly EvaluationItem[]): void {
        const width = doc.page.width - MARGIN * 2;
        const cols = [width * 0.3, width * 0.55, width * 0.15];
        const xs = [MARGIN, MARGIN + cols[0], MARGIN + cols[0] + cols[1]];
        const bottom = (): number => doc.page.height - doc.page.margins.bottom;

        for (const row of items) {
            const cells: { text: string; font: string }[] = [
                { text: `${row.name} — ${row.description}`, font: 'bold' },
                { text: row.comment, font: 'regular' },
                { text: row.verdict, font: 'bold' },
            ];
            doc.fontSize(9);
            const heights = cells.map((cell, i) =>
                doc.font(cell.font).heightOfString(cell.text, { width: cols[i] - CELL_PAD * 2 }),
            );
            const rowHeight = Math.max(...heights) + CELL_PAD * 2;
            if (doc.y + rowHeight > bottom() && doc.y > doc.page.margins.top) doc.addPage();

            const top = doc.y;
            doc.lineWidth(0.5).strokeColor('#999999');
            cells.forEach((cell, i) => {
                doc.rect(xs[i], top, cols[i], rowHeight).stroke();
                doc.font(cell.font)
                    .fontSize(9)
                    .fillColor('#000000')
                    .text(cell.text, xs[i] + CELL_PAD, top + CELL_PAD, {
                        width: cols[i] - CELL_PAD * 2,
                        lineBreak: true,
                    });
            });
            doc.x = MARGIN;
            doc.y = top + rowHeight;
        }
        doc.moveDown(0.5);
    }
}
