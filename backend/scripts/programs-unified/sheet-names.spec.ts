import { describe, expect, it } from 'vitest';
import { hasSheet, sameSheet, sheetKey } from './sheet-names';

describe('sheetKey', () => {
    it('сравнивает имена Google и xlsx без «/»', () => {
        expect(sameSheet('БАК/СПЦ', 'БАКСПЦ')).toBe(true);
        expect(sameSheet('МБ ЮФУ/БГИ/СПИГ', 'МБ ЮФУБГИСПИГ')).toBe(true);
        expect(sameSheet('ЕГЭ/ОГЭ', 'ЕГЭОГЭ')).toBe(true);
    });

    it('учитывает обрезку имени до 31 символа в xlsx', () => {
        const google = 'Памятка/по группам продуктов и тарифов';
        const xlsx = 'Памяткапо группам продуктов и тарифов'.slice(0, 31);
        expect(sheetKey(google)).toHaveLength(31);
        expect(sameSheet(google, xlsx)).toBe(true);
    });

    it('пробел в конце значим: «МБ ПО » и «МБ ПО» — разные листы', () => {
        expect(sameSheet('МБ ПО ', 'МБ ПО')).toBe(false);
        expect(hasSheet(new Set(['МБ ПО ']), 'МБ ПО')).toBe(false);
        expect(hasSheet(new Set(['МБ ПО ']), 'МБ ПО ')).toBe(true);
    });
});
