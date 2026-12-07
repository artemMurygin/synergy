import { describe, expect, it } from 'vitest';
import { DepartmentScore } from '../../../domain/quality-report/department-score';
import { QualityScore } from '../../../domain/quality-report/quality-score';
import { SalesDepartment } from '../../../domain/quality-report/sales-department';

describe('SalesDepartment.fromFieldValue', () => {
    it.each([
        ['3 ЯР', '3 ЯР', 'Ярославль · ОП 3'],
        ['1 ВР', '1 ВР', 'Воронеж · ОП 1'],
        ['5 УЛ', '5 УЛ', 'Ульяновск · ОП 5'],
        ['  3 ЯР  ', '3 ЯР', 'Ярославль · ОП 3'],
        ['3 яр', '3 яр', 'Ярославль · ОП 3'],
        ['ОП 10', 'ОП 10', 'ОП 10'],
        ['ОПП 2', 'ОПП 2', 'ОПП 2'],
        ['ГП ОП 14.1', 'ГП ОП 14.1', 'ГП ОП 14.1'],
    ])('%s', (raw, key, label) => {
        const d = SalesDepartment.fromFieldValue(raw);
        expect(d?.key).toBe(key);
        expect(d?.label).toBe(label);
    });

    it('пустое или null — null', () => {
        expect(SalesDepartment.fromFieldValue(null)).toBeNull();
        expect(SalesDepartment.fromFieldValue('')).toBeNull();
        expect(SalesDepartment.fromFieldValue('   ')).toBeNull();
    });
});

describe('DepartmentScore', () => {
    it('неизменяемая строка', () => {
        const department = SalesDepartment.fromFieldValue('ОП 10');
        if (department === null) throw new Error('department expected');
        const score = QualityScore.fromPercent(80);
        const row = DepartmentScore.create(department, score, 7);
        expect(row.department).toBe(department);
        expect(row.score).toBe(score);
        expect(row.calls).toBe(7);
        expect(Object.isFrozen(row)).toBe(true);
    });
});
