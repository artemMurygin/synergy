# Рецепты pptxgenjs

Скрипт CommonJS, запускается в `run_script`. Единицы везде дюймы, цвета hex без `#`. Раскладки и палитры — `layouts.md`, `palettes.md`. Шаблон скрипта целиком — в конце.

## Основа
```js
const pptxgen = require('pptxgenjs');
const pptx = new pptxgen();
pptx.layout = 'LAYOUT_WIDE'; // 13.33 x 7.5, 16:9
pptx.title = 'Отчёт за месяц';
const C = { primary: '1F3A5F', dark: '14263F', accent: 'F28C28', light: 'F4F7FA', text: '1E2933' };
const FONT = 'Calibri';
```

## Мастер слайдов и номера
```js
pptx.defineSlideMaster({
  title: 'CONTENT',
  background: { color: 'FFFFFF' },
  objects: [
    { rect: { x: 0, y: 0, w: 13.33, h: 0.12, fill: { color: C.primary } } },
    { text: { text: 'Название отчёта', options: { x: 0.5, y: 7.05, w: 8, h: 0.3, fontFace: FONT, fontSize: 12, color: '6B7280' } } },
  ],
  slideNumber: { x: 12.2, y: 7.05, w: 0.6, h: 0.3, fontFace: FONT, fontSize: 12, color: '6B7280', align: 'right' },
});
pptx.defineSlideMaster({ title: 'TITLE', background: { color: C.dark } });
const slide = pptx.addSlide({ masterName: 'CONTENT' });
```
Фон слайда по-другому: `slide.background = { color: C.primary }`.

## Текст и пункты
```js
slide.addText('Заголовок слайда', { x: 0.5, y: 0.4, w: 12.33, h: 0.9, fontFace: FONT, fontSize: 30, bold: true, color: C.primary, valign: 'middle', margin: 0 });
slide.addText(
  [
    { text: 'Первый пункт', options: { bullet: true, breakLine: true } },
    { text: 'Второй пункт', options: { bullet: true, breakLine: true } },
  ],
  { x: 0.5, y: 1.6, w: 6, h: 3, fontFace: FONT, fontSize: 18, color: C.text, valign: 'top', paraSpaceAfter: 8 },
);
```
Для нескольких пунктов нужен `breakLine: true` у каждого фрагмента, кроме последнего. Текст из данных передавай как строку в `text`, не склеивай с кодом.

## Фигуры, заливки и тени
```js
slide.addShape(pptx.ShapeType.rect, { x: 0.5, y: 2.2, w: 3, h: 2.4, fill: { color: 'FFFFFF' }, line: { color: 'D9E1EA', width: 1 }, shadow: { type: 'outer', color: '000000', opacity: 0.15, blur: 6, offset: 2, angle: 90 } });
slide.addShape(pptx.ShapeType.rect, { x: 0.5, y: 2.2, w: 3, h: 0.08, fill: { color: C.accent }, line: { color: C.accent, width: 0 } });
slide.addShape(pptx.ShapeType.roundRect, { x: 4, y: 2.2, w: 3, h: 2.4, fill: { color: C.light }, rectRadius: 0.1, line: { color: C.light, width: 0 } });
```
Тень задавай объектом нового экземпляра для каждой фигуры, не переиспользуй один объект опций (pptxgenjs изменяет его).

## Карточка показателя
```js
function kpiCard(slide, x, w, value, label, delta) {
  slide.addShape(pptx.ShapeType.rect, { x, y: 2.2, w, h: 2.4, fill: { color: C.light }, line: { color: C.light, width: 0 } });
  slide.addShape(pptx.ShapeType.rect, { x, y: 2.2, w, h: 0.08, fill: { color: C.primary }, line: { color: C.primary, width: 0 } });
  slide.addText(value, { x, y: 2.5, w, h: 1, fontFace: FONT, fontSize: 44, bold: true, color: C.primary, align: 'center', valign: 'middle' });
  slide.addText(label, { x, y: 3.5, w, h: 0.5, fontFace: FONT, fontSize: 16, color: C.text, align: 'center' });
  slide.addText(delta, { x, y: 4.0, w, h: 0.4, fontFace: FONT, fontSize: 14, bold: true, color: delta.startsWith('-') ? 'C62828' : '2E7D32', align: 'center' });
}
```

## Таблица с шапкой и зеброй
```js
const header = ['Менеджер', 'Звонков', 'Оценка'].map((t) => ({ text: t, options: { bold: true, color: 'FFFFFF', fill: { color: C.primary }, align: 'left' } }));
const data = [['Иванов', 120, 4.6], ['Петров', 98, 4.2], ['Сидоров', 87, 3.9]];
const body = data.map((r, i) => r.map((v, j) => ({ text: String(v), options: { fill: { color: i % 2 ? 'FFFFFF' : C.light }, align: j === 0 ? 'left' : 'right', color: C.text } })));
slide.addTable([header, ...body], { x: 0.5, y: 1.6, w: 12.33, colW: [6.33, 3, 3], rowH: 0.45, fontFace: FONT, fontSize: 16, border: { type: 'solid', pt: 0.5, color: 'D9E1EA' }, valign: 'middle' });
```
Значения ячеек приводи к строке. Сумма `colW` равна `w`.

## Диаграмма в цветах палитры
```js
slide.addChart(pptx.charts.BAR, [{ name: 'Продажи', labels: ['Янв', 'Фев', 'Мар'], values: [120, 150, 170] }], {
  x: 0.5, y: 1.6, w: 8, h: 5, barDir: 'col', chartColors: [C.primary, C.accent],
  showValue: true, dataLabelFontSize: 14, dataLabelColor: C.text,
  catAxisLabelFontSize: 14, valAxisLabelFontSize: 14, valGridLine: { color: 'E5E7EB', size: 0.5 },
  showLegend: false,
});
```
Несколько серий: добавь объекты в массив и `showLegend: true, legendPos: 'b', legendFontSize: 14`. Круговая — `pptx.charts.PIE` с `chartColors` на каждый сектор и `showPercent: true`. Линейная — `pptx.charts.LINE`.

## Изображения из рабочей папки
```js
const fs = require('fs');
const b64 = fs.readFileSync('logo.png').toString('base64');
slide.addImage({ data: 'image/png;base64,' + b64, x: 10.8, y: 0.4, w: 2, h: 0.8 });
// или по пути в рабочей папке: slide.addImage({ path: 'logo.png', x: 10.8, y: 0.4, w: 2, h: 0.8 });
```
Внешние `http`-пути не используй, бери файлы из рабочей папки. Сохраняй пропорции, указывая `sizing: { type: 'contain', w, h }`.

## Заметки докладчика
```js
slide.addNotes('Основной вывод: продажи выросли на 12 %. Упомянуть новый канал.');
```

## Запись
```js
await pptx.writeFile({ fileName: 'report.pptx' });
```

## Подводные камни
- Единицы дюймы, не пиксели и не EMU. Слайд 13,33 x 7,5: x + w не больше 12,83, y + h не больше 7,0 (поля 0,5).
- `fit: 'shrink'` в LibreOffice не работает, текст останется крупным и выйдет за блок. Подгоняй размер заранее: оцени число знаков (`W * 72 / (0.5 * pt)` знаков в строке), число строк и высоту `строк * pt * 1.2 / 72`; не помещается — сократи текст или раздели слайд. Не опускай текст ниже 14 pt.
- Не используй `#` в цветах, иначе файл будет повреждён.
- Не переиспользуй один объект опций для разных вызовов (тень, граница): создавай новый.
- `await pptx.writeFile(...)`, иначе файл не успеет записаться.
- Кириллица в тексте работает; в `fileName` лучше латиница.
- Диаграмме нужны числа в `values`, не строки; метки `labels` — строки.
- Один слайд — одна мысль, не больше 6 пунктов.
