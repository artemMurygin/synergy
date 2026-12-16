# Модуль synergy-brand

Подключение в скрипте `run_script` (CommonJS): `const brand = require('synergy-brand');`. Модуль без зависимостей, значения заморожены, читает только `brand.json`. Правила применения — `SKILL.md`.

## API

- `brand.colors` — токены цвета с `#` (`brandRed`, `ink`, `ink60`, `surfaceAlt`, `border`, `brandRedSoft`, ...).
- `brand.hex(token)` — `'ED131C'` без `#` (pptxgenjs, docx). `brand.argb(token)` — `'FFED131C'` (exceljs). Неизвестный токен — ошибка со списком доступных.
- `brand.fonts` — `{ display, body }` (имена семейств из `brand.json`).
- `brand.fontFace(role, weight)` — `{ fontFace, bold }`; `role` — `'display' | 'body'`, `weight` — 400/500/600/700. Разверни в опции: `{ ...brand.fontFace('display', 600), fontSize: 32 }`.
- `brand.type` — шкала размеров (`type.slide`, `type.document`, `type.spreadsheet`) из `typeScale`.
- `brand.layout` — поля и размеры листа; `brand.chartSeries` — цвета серий графика по порядку.
- `brand.tileColors(index)` — `{ bg, fg }` hex для плашки цифр по порядку (для `KEY_NUMBERS_TILES` и своих плашек).
- `brand.assets` — абсолютные пути к PNG: `logo`, `logoWhite`, `mark`, `sign`, `signWhite15`, `signWhite06`. `brand.logoAspect` — ширина/высота логотипа (8.015).
- `brand.masters` — имена мастеров. `brand.masterArea(name)` — `{ x, y, w, h }` в дюймах: поле, куда кладутся свои объекты поверх мастера.
- `brand.setupPresentation(pres, format)` — формат `'slide'` (13.333 x 7.5 in) или `'a4'` (8.27 x 11.69 in) на всю презентацию: размер, шрифты темы, регистрация мастеров своего формата. Мастер чужого формата в `addSlide` — ошибка с перечнем доступных.

## Мастера

| Формат | Мастер              | Когда                                      | Плейсхолдеры                        |
| ------ | ------------------- | ------------------------------------------ | ----------------------------------- |
| slide  | `TITLE`             | титул, тёмный, знак красный                | `title`, `subtitle`, `meta`         |
| slide  | `SECTION`           | раздел, тёмный                             | `number`, `title`, `subtitle`       |
| slide  | `SECTION_RED`       | раздел-пауза, красный                      | `number`, `title`                   |
| slide  | `CONTENT`           | основной слайд: заголовок и текст, светлый | `title`, `body`                     |
| slide  | `CONTENT_DARK`      | один тезис или вывод, тёмный               | `title`, `body`                     |
| slide  | `TWO_COLUMNS`       | сравнение, две колонки                     | `title`, `left`, `right`            |
| slide  | `KEY_NUMBERS`       | ряд из 2-4 крупных цифр                    | `title`, `numbers`, `source`        |
| slide  | `KEY_NUMBERS_TILES` | цифры плашками                             | `title`, `numbers`                  |
| slide  | `IMAGE_SPLIT`       | текст слева, фото справа                   | `pic`, `title`, `body`              |
| slide  | `STATEMENT`         | цитата, мягкая красная заливка             | `quote`, `attribution`              |
| slide  | `CLOSING`           | итог и контакты, красный                   | `headline`, `contacts`              |
| a4     | `A4_COVER`          | обложка документа                          | `title`, `subtitle`, `body`         |
| a4     | `A4_PAGE`           | страница                                   | `meta`, `title`, `subtitle`, `body` |

Фон, логотип, номер слайда, знак и декор уже в мастере: не рисуй их заново. Типовые слайды собирай только на мастерах; свой макет без мастера — лишь для слайдов, для которых подходящего мастера нет (таблица на весь слайд, диаграмма).

## pptxgenjs

```js
const pptxgen = require('pptxgenjs');
const brand = require('synergy-brand');

const pres = new pptxgen();
brand.setupPresentation(pres, 'slide');

const t = pres.addSlide({ masterName: brand.masters.TITLE });
t.addText('Через 10 месяцев — аналитик данных', { placeholder: 'title' });
t.addText('Программа переподготовки', { placeholder: 'subtitle' });

// Свой объект поверх мастера: внутри masterArea.
const area = brand.masterArea('CONTENT');
const s = pres.addSlide({ masterName: brand.masters.CONTENT });
s.addText('Что даёт программа', { placeholder: 'title' });
s.addTable(rows, {
    x: area.x,
    y: area.y,
    w: area.w,
    fontFace: brand.fonts.body,
    fontSize: 14,
    color: brand.hex('ink'),
    border: { type: 'solid', pt: 0.75, color: brand.hex('border') },
});
// Плашка поверх мастера:
const tile = brand.tileColors(0);
s.addShape(pres.ShapeType.roundRect, {
    x: area.x,
    y: area.y + 2,
    w: 3,
    h: 1.4,
    rectRadius: 0.15,
    fill: { color: tile.bg },
    line: { type: 'none' },
});
s.addText('120 000 ₽', {
    x: area.x,
    y: area.y + 2,
    w: 3,
    h: 1.4,
    align: 'center',
    valign: 'middle',
    color: tile.fg,
    ...brand.fontFace('display', 500),
    fontSize: 36,
});

// Знак как мотив добавляют только мастера; на обычном слайде знак не ставь.
await pres.writeFile({ fileName: 'deck.pptx' });
```

Документ-презентация A4: `brand.setupPresentation(pres, 'a4')`, мастера `A4_COVER` и `A4_PAGE`.

## docx

```js
const {
    Document,
    Packer,
    Paragraph,
    TextRun,
    ImageRun,
    Table,
    TableRow,
    TableCell,
    ShadingType,
    WidthType,
} = require('docx');
const fs = require('node:fs');
const brand = require('synergy-brand');
const body = brand.fontFace('body', 400).fontFace;
const display = brand.fonts.display;

const doc = new Document({
    styles: {
        default: { document: { run: { font: body, size: 22, color: brand.hex('ink') } } },
        paragraphStyles: [
            {
                id: 'Heading1',
                name: 'Heading 1',
                basedOn: 'Normal',
                next: 'Normal',
                quickFormat: true,
                run: { font: display, size: 40, bold: true, color: brand.hex('ink') },
                paragraph: { spacing: { before: 360, after: 160 }, keepNext: true },
            },
        ],
    },
    sections: [
        {
            children: [
                // Логотип на первой странице: высота по logoAspect, не растягивать.
                new Paragraph({
                    children: [
                        new ImageRun({
                            type: 'png',
                            data: fs.readFileSync(brand.assets.logo),
                            transformation: {
                                width: 140,
                                height: Math.round(140 / brand.logoAspect),
                            },
                        }),
                    ],
                }),
                new Paragraph({ heading: 'Heading1', children: [new TextRun('Заголовок-вывод')] }),
                // Шапка таблицы: surfaceSunken, текстовый шрифт 600, без вертикальных линий.
                new TableCell({
                    shading: { type: ShadingType.CLEAR, fill: brand.hex('surfaceSunken') },
                    children: [
                        new Paragraph({
                            children: [new TextRun({ text: 'Показатель', font: body, bold: true })],
                        }),
                    ],
                }),
            ],
        },
    ],
});
fs.writeFileSync('report.docx', await Packer.toBuffer(doc));
```

Красный (`brandRed`) — один акцент на страницу; обложку документа строй как А4-презентацию через `A4_COVER`, если нужен знак.

## exceljs

```js
const ExcelJS = require('exceljs');
const brand = require('synergy-brand');
const wb = new ExcelJS.Workbook();
const ws = wb.addWorksheet('Свод', { views: [{ state: 'frozen', ySplit: 2 }] });
ws.getCell('A1').value = 'Свод по программам';
ws.getCell('A1').font = {
    name: brand.fonts.display,
    size: 16,
    bold: true,
    color: { argb: brand.argb('ink') },
};
const head = ws.getRow(2);
head.values = ['Программа', 'Цена'];
head.eachCell((c) => {
    c.font = { name: brand.fonts.body, bold: true, color: { argb: brand.argb('ink') } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: brand.argb('surfaceSunken') } };
    c.border = { bottom: { style: 'thin', color: { argb: brand.argb('border') } } };
});
ws.autoFilter = 'A2:B2';
ws.getColumn(2).numFmt = '#,##0 "₽"';
await wb.xlsx.writeFile('svod.xlsx');
```
