# Справочник по библиотекам

Все примеры CommonJS, запускаются внутри `async function main()` в `run_script`. Оформление — в скилле вида документа.

## exceljs
```js
const ExcelJS = require('exceljs');
const wb = new ExcelJS.Workbook();
const ws = wb.addWorksheet('Данные');
ws.columns = [{ header: 'Отдел', key: 'dept', width: 20 }, { header: 'Сумма', key: 'sum', width: 14 }];
ws.addRow({ dept: 'Продажи', sum: 120 });
ws.getCell('B3').value = { formula: 'SUM(B2:B2)' };
await wb.xlsx.writeFile('data.xlsx');
```
Чтение: `await wb.xlsx.readFile('in.xlsx')`. Диаграммы не создаёт.

## docx
```js
const fs = require('fs');
const { Document, Packer, Paragraph, TextRun } = require('docx');
const doc = new Document({ sections: [{ children: [new Paragraph({ children: [new TextRun('Текст')] })] }] });
fs.writeFileSync('doc.docx', await Packer.toBuffer(doc));
```

## pptxgenjs
```js
const pptxgen = require('pptxgenjs');
const pptx = new pptxgen();
pptx.layout = 'LAYOUT_WIDE';
pptx.addSlide().addText('Заголовок', { x: 0.5, y: 0.5, w: 12.3, h: 1, fontSize: 32 });
await pptx.writeFile({ fileName: 'deck.pptx' });
```

## jszip
Для чтения пакета OOXML (редко нужно; чужие файлы правь `docx_edit` и `pptx_edit`):
```js
const JSZip = require('jszip');
const fs = require('fs');
const zip = await JSZip.loadAsync(fs.readFileSync('in.pptx'));
console.log(Object.keys(zip.files).length);
```

## Изображения
Картинки и графики-изображения сохраняй в рабочую папку и подключай по пути или в base64. Сети нет: внешние ссылки на картинки не работают.
