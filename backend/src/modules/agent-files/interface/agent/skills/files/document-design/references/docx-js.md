# Рецепты docx (библиотека `docx`)

CommonJS внутри `async function main()`. Цвета hex без `#`. Единицы: размер шрифта `size` — полупункты (22 = 11 pt); отступы, интервалы и ширины — twip (1 pt = 20 twip, 1 дюйм = 1440, A4 = 11906 x 16838). Примеры собираются в один скрипт.

## Заготовка и стили
```js
const fs = require('fs');
const {
  Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType, PageBreak, PageNumber,
  Header, Footer, Table, TableRow, TableCell, WidthType, ShadingType, BorderStyle,
  TableOfContents, LevelFormat, ImageRun, VerticalAlign,
} = require('docx');

const P = { primary: '1F3A5F', accent: 'F28C28', light: 'F4F7FA', text: '1E2933', border: 'D9E1EA' };
const FONT = 'Calibri';

const styles = {
  default: { document: { run: { font: FONT, size: 22, color: P.text }, paragraph: { spacing: { line: 276, after: 140 } } } },
  paragraphStyles: [
    { id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', next: 'Normal', quickFormat: true,
      run: { font: FONT, size: 36, bold: true, color: P.primary },
      paragraph: { spacing: { before: 360, after: 160 }, keepNext: true, outlineLevel: 0 } },
    { id: 'Heading2', name: 'Heading 2', basedOn: 'Normal', next: 'Normal', quickFormat: true,
      run: { font: FONT, size: 28, bold: true, color: P.primary },
      paragraph: { spacing: { before: 280, after: 120 }, keepNext: true, outlineLevel: 1 } },
    { id: 'Heading3', name: 'Heading 3', basedOn: 'Normal', next: 'Normal', quickFormat: true,
      run: { font: FONT, size: 24, bold: true, color: P.text },
      paragraph: { spacing: { before: 200, after: 100 }, keepNext: true, outlineLevel: 2 } },
  ],
};
```
Идентификаторы `Heading1…3` переопределяют встроенные стили, поэтому `HeadingLevel.HEADING_1` получает ваше оформление и попадает в оглавление.

## Титульная страница
```js
const title = [
  new Paragraph({ spacing: { before: 3000 }, children: [new TextRun({ text: 'Отчёт по итогам месяца', font: FONT, size: 64, bold: true, color: P.primary })] }),
  new Paragraph({ border: { top: { style: BorderStyle.SINGLE, size: 18, color: P.accent, space: 8 } }, spacing: { before: 200, after: 200 },
    children: [new TextRun({ text: 'Отдел продаж, ноябрь 2026', size: 32, color: '6B7280' })] }),
  new Paragraph({ children: [new TextRun({ text: 'Подготовлено: Иванов И. И.', size: 24 })] }),
  new Paragraph({ children: [new PageBreak()] }),
];
```

## Оглавление, абзацы, выводы, списки
```js
const toc = [
  new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun('Содержание')] }),
  new TableOfContents('Содержание', { hyperlink: true, headingStyleRange: '1-3' }),
  new Paragraph({ children: [new PageBreak()] }),
];
const numbering = {
  config: [
    { reference: 'bullets', levels: [{ level: 0, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 720, hanging: 360 } } } }] },
    { reference: 'numbers', levels: [{ level: 0, format: LevelFormat.DECIMAL, text: '%1.', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 720, hanging: 360 } } } }] },
  ],
};
const bullet = (text) => new Paragraph({ numbering: { reference: 'bullets', level: 0 }, children: [new TextRun(text)] });
const callout = (text) => new Paragraph({
  shading: { type: ShadingType.CLEAR, fill: P.light, color: 'auto' },
  border: { left: { style: BorderStyle.SINGLE, size: 24, color: P.accent, space: 8 } },
  spacing: { before: 120, after: 120 }, indent: { left: 200 },
  children: [new TextRun({ text, bold: true })],
});
```
Оглавление заполняется Word при открытии и обновлении полей; в LibreOffice и в проверке его содержимое может быть пустым до обновления. Не полагайся на него как на единственную навигацию.

## Таблица с шапкой и зеброй
```js
function dataTable(headers, rows, widths) { // widths в twip, сумма 9026 для A4 с полями 1 дюйм
  const side = { style: BorderStyle.SINGLE, size: 4, color: P.border };
  const borders = { top: side, bottom: side, left: side, right: side };
  const cell = (text, w, opts = {}) => new TableCell({
    width: { size: w, type: WidthType.DXA }, borders, verticalAlign: VerticalAlign.CENTER,
    margins: { top: 80, bottom: 80, left: 120, right: 120 },
    shading: opts.fill ? { type: ShadingType.CLEAR, fill: opts.fill, color: 'auto' } : undefined,
    children: [new Paragraph({ alignment: opts.right ? AlignmentType.RIGHT : AlignmentType.LEFT, spacing: { after: 0 },
      children: [new TextRun({ text: String(text), bold: opts.bold, color: opts.color, size: 20 })] })],
  });
  const head = new TableRow({ tableHeader: true, children: headers.map((h, i) => cell(h, widths[i], { fill: P.primary, bold: true, color: 'FFFFFF', right: i > 0 })) });
  const body = rows.map((r, ri) => new TableRow({ children: r.map((v, i) => cell(v, widths[i], { fill: ri % 2 ? undefined : P.light, right: i > 0 })) }));
  return new Table({ width: { size: widths.reduce((a, b) => a + b, 0), type: WidthType.DXA }, columnWidths: widths, rows: [head, ...body] });
}
```
`TextRun` принимает данные как строку. Задавай и `columnWidths`, и ширину каждой ячейки.

## Колонтитулы и нумерация страниц
```js
const header = new Header({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ text: 'Отчёт по итогам месяца', size: 18, color: '6B7280' })] })] });
const footer = new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [
  new TextRun({ text: 'Страница ', size: 18, color: '6B7280' }),
  new TextRun({ children: [PageNumber.CURRENT], size: 18, color: '6B7280' }),
  new TextRun({ text: ' из ', size: 18, color: '6B7280' }),
  new TextRun({ children: [PageNumber.TOTAL_PAGES], size: 18, color: '6B7280' }),
] })] });
```

## Изображения
```js
const png = fs.existsSync('chart.png') ? fs.readFileSync('chart.png') : null;
const picture = png && new Paragraph({ alignment: AlignmentType.CENTER, children: [new ImageRun({ type: 'png', data: png, transformation: { width: 480, height: 270 } })] });
```
`type` обязателен (`'png'`, `'jpg'`). Размер `transformation` в пикселях при 96 dpi.

## Сборка и запись
```js
const children = [
  ...title, ...toc,
  new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun('Итоги')] }),
  new Paragraph({ children: [new TextRun('Продажи выросли на 12 % относительно прошлого месяца.')] }),
  callout('Вывод: план выполнен на 112 %.'),
  bullet('Первый пункт'),
  bullet('Второй пункт'),
  new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun('Показатели')] }),
  dataTable(['Отдел', 'План', 'Факт'], [['Продажи', '1 000', '1 120'], ['Опт', '800', '640']], [4026, 2500, 2500]),
];
if (picture) children.push(picture);
const doc = new Document({
  creator: 'Отчёт', title: 'Отчёт по итогам месяца', styles, numbering,
  sections: [{
    properties: { titlePage: true, page: { size: { width: 11906, height: 16838 }, margin: { top: 1440, right: 1440, bottom: 1440, left: 1440 } } },
    headers: { default: header, first: new Header({ children: [new Paragraph('')] }) },
    footers: { default: footer, first: new Footer({ children: [new Paragraph('')] }) },
    children,
  }],
});
fs.writeFileSync('report.docx', await Packer.toBuffer(doc));
console.log('готово: report.docx');
```

## Подводные камни
- `Packer.toBuffer` асинхронна: `await`, затем `fs.writeFileSync`.
- Размер шрифта в полупунктах (`size: 22` = 11 pt), отступы и интервалы в twip (`after: 140` = 7 pt, `line: 276` = 1.15).
- Данные пиши только в `TextRun` (строка `text`); числа приводи `String(...)`, иначе ошибка.
- Не вставляй `\n` в `TextRun`: для переноса используй `break: 1` или отдельный абзац.
- Не используй юникодные маркеры вместо списков, пустые абзацы вместо отступов и разрывов.
- Цвета без `#`. Для заливки ячеек `ShadingType.CLEAR`, не `SOLID` (иначе чёрный фон).
- Ширина таблицы в DXA: сумма `columnWidths` не больше ширины текста страницы (A4 с полями 1 дюйм — 9026).
- Оглавление требует стилей заголовков и обновления полей в Word.
- Кириллица работает без дополнительных настроек; задай шрифт в стилях.
