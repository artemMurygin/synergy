# Рецепты exceljs

CommonJS внутри `async function main()`. Цвета в формате ARGB: `'FF1F3A5F'` (непрозрачный `FF` + hex палитры). Пример собран из блоков ниже.

## Данные и шапка
```js
const ExcelJS = require('exceljs');
const wb = new ExcelJS.Workbook();
const ws = wb.addWorksheet('Продажи', { views: [{ state: 'frozen', ySplit: 1, xSplit: 1 }] });
const P = { primary: 'FF1F3A5F', light: 'FFF4F7FA', border: 'FFD9E1EA' };
const columns = [
  { header: 'Отдел', key: 'dept', type: 'text' },
  { header: 'План', key: 'plan', type: 'money' },
  { header: 'Факт', key: 'fact', type: 'money' },
  { header: 'Выполнение', key: 'pct', type: 'percent' },
  { header: 'Дата', key: 'date', type: 'date' },
];
const FORMATS = { money: '#,##0.00 "₽"', percent: '0.0%', date: 'dd.mm.yyyy', int: '#,##0' };
ws.columns = columns.map((c) => ({ header: c.header, key: c.key, width: 12 }));
const rows = [
  { dept: 'Продажи', plan: 1000000, fact: 1120000, date: new Date(2026, 10, 30) },
  { dept: 'Опт', plan: 800000, fact: 640000, date: new Date(2026, 10, 30) },
];
rows.forEach((r, i) => {
  const n = i + 2;
  ws.addRow({ dept: r.dept, plan: r.plan, fact: r.fact, pct: { formula: `C${n}/B${n}` }, date: r.date });
});
```

```js
const head = ws.getRow(1);
head.height = 28;
head.eachCell((cell) => {
  cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 12 };
  cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: P.primary } };
  cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
});
```

## Зебра, рамки, форматы
```js
const lastRow = ws.rowCount;
const border = { style: 'thin', color: { argb: P.border } };
for (let r = 2; r <= lastRow; r++) {
  ws.getRow(r).eachCell({ includeEmpty: true }, (cell) => {
    cell.border = { top: border, left: border, bottom: border, right: border };
    if (r % 2 === 1) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: P.light } };
  });
}
columns.forEach((c, i) => {
  const col = ws.getColumn(i + 1);
  if (FORMATS[c.type]) col.numFmt = FORMATS[c.type];
  const right = c.type !== 'text';
  for (let r = 1; r <= lastRow; r++) {
    const cell = ws.getRow(r).getCell(i + 1);
    cell.alignment = { ...cell.alignment, horizontal: right ? 'right' : 'left', vertical: 'middle' };
  }
});
```
Числовой формат колонки не заменяет данные: значения записывай числами и `Date`. Заголовки числовых столбцов выровнены так же, как данные (после этого блока шапку можно снова выровнять по центру).

## Ширина по содержимому
```js
ws.columns.forEach((col) => {
  let max = String(col.header ?? '').length;
  col.eachCell({ includeEmpty: false }, (cell) => {
    const v = cell.value;
    const text = v instanceof Date ? 'dd.mm.yyyy' : typeof v === 'object' && v !== null ? '0000000000' : String(v ?? '');
    max = Math.max(max, text.length);
  });
  col.width = Math.min(50, Math.max(8, max + 2));
});
```
Для формул длину берут по ожидаемому числу (задай запас 12 знаков).

## Автофильтр
```js
ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: ws.rowCount, column: columns.length } };
```

## Итоговая строка формулами
```js
const total = ws.addRow({ dept: 'Итого' });
const tr = total.number;
total.getCell(2).value = { formula: `SUM(B2:B${tr - 1})` };
total.getCell(3).value = { formula: `SUM(C2:C${tr - 1})` };
total.getCell(4).value = { formula: `C${tr}/B${tr}` };
total.eachCell((cell) => {
  cell.font = { bold: true };
  cell.border = { top: { style: 'medium', color: { argb: P.primary } } };
});
```
Формулу пиши без начального `=`. `exceljs` не вычисляет результат: значение появится при открытии или пересчёте проверкой. Для чтения результата по желанию задай `{ formula, result }`.

## Условное форматирование
```js
const last = ws.rowCount - 1; // без итоговой строки
ws.addConditionalFormatting({
  ref: `D2:D${last}`,
  rules: [
    { type: 'cellIs', operator: 'lessThan', formulae: [1], priority: 1, style: { fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFFBE4E4' } }, font: { color: { argb: 'FFC62828' } } } },
    { type: 'cellIs', operator: 'greaterThanOrEqual', formulae: [1], priority: 2, style: { font: { color: { argb: 'FF2E7D32' } } } },
  ],
});
ws.addConditionalFormatting({
  ref: `C2:C${last}`,
  rules: [{ type: 'dataBar', priority: 3, minLength: 0, maxLength: 100, gradient: false,
    cfvo: [{ type: 'min' }, { type: 'max' }], color: { argb: 'FF8FA3B8' } }],
});
ws.addConditionalFormatting({
  ref: `B2:B${last}`,
  rules: [{ type: 'colorScale', priority: 4,
    cfvo: [{ type: 'min' }, { type: 'max' }],
    color: [{ argb: 'FFFFFFFF' }, { argb: 'FF8FA3B8' }] }],
});
ws.addConditionalFormatting({
  ref: `D2:D${last}`,
  rules: [{ type: 'iconSet', priority: 5, iconSet: '3TrafficLights1',
    cfvo: [{ type: 'num', value: 0 }, { type: 'num', value: 0.8 }, { type: 'num', value: 1 }] }],
});
```
Не накладывай на один диапазон несколько заливок; приоритеты уникальны. Проверь результат `file_verify`.

## Печать
```js
ws.pageSetup = {
  orientation: 'landscape', paperSize: 9, // A4
  fitToPage: true, fitToWidth: 1, fitToHeight: 0,
  printTitlesRow: '1:1',
  margins: { left: 0.4, right: 0.4, top: 0.6, bottom: 0.6, header: 0.3, footer: 0.3 },
};
ws.headerFooter.oddFooter = '&CСтраница &P из &N';
```
Альбомная ориентация и «по ширине» — для листов шире примерно 8 столбцов.

## Текст, похожий на формулу
```js
function asData(v) {
  return typeof v === 'string' && /^[=+\-@]/.test(v) ? { text: v, isText: true } : { text: v, isText: false };
}
const d = asData('=1+1');
const cell = ws.getCell('F2');
cell.value = String(d.text);
if (d.isText) cell.numFmt = '@';
```
Формулой записывай только свои расчёты, остальные значения пользователя — данные.

## Запись
```js
await wb.xlsx.writeFile('report.xlsx');
console.log('строк:', ws.rowCount);
```

## Подводные камни
- Без `await` перед `writeFile` файл будет пустым.
- Цвет в ARGB (8 знаков); 6 знаков даст неверный цвет.
- Названия листов до 31 знака, без `\ / ? * [ ]`.
- `ws.columns = ...` перезаписывает ширины: задавай ширину после заполнения.
- Один и тот же объект стиля не меняй между ячейками после присвоения: создавай новый.
- Не складывай числа как строки: формат не применится, итоги не посчитаются.
- Диаграмм `exceljs` не создаёт.
