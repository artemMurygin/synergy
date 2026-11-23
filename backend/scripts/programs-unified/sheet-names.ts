/** Максимальная длина имени листа в xlsx: длиннее Google обрезает при экспорте. */
export const XLSX_SHEET_NAME_MAX = 31;

/**
 * Ключ сравнения имён листов. Google называет листы «БАК/СПЦ», а xlsx-экспорт и конфиг sheets-qa — «БАКСПЦ»:
 * в xlsx символы `/ \ ? * [ ] :` запрещены и вырезаются, имя обрезается до 31 символа. Пробелы по краям
 * значимы: «МБ ПО » (не учитывается, D11) и «МБ ПО» — разные листы.
 */
export function sheetKey(name: string): string {
    return name.replace(/[/\\?*[\]:]/g, '').slice(0, XLSX_SHEET_NAME_MAX);
}

export function sameSheet(a: string, b: string): boolean {
    return sheetKey(a) === sheetKey(b);
}

/** Есть ли лист в наборе с учётом разницы имён Google/xlsx. */
export function hasSheet(names: Iterable<string>, name: string): boolean {
    for (const item of names) if (sameSheet(item, name)) return true;
    return false;
}
