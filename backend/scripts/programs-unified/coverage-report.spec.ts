import { describe, expect, it } from 'vitest';
import { buildCoverageReport } from './coverage-report';
import type { ManifestProgram } from './manifest';

const p = (row: number): ManifestProgram => ({
    id: `ЦП!СПО!R${row}`, book: 'ЦП', sheet: 'СПО', row, block: 'СПО', faculty: 'Ф', title: `П${row}`,
});

describe('buildCoverageReport', () => {
    it('сопоставляет манифест и результат пачки', () => {
        const r = buildCoverageReport(
            [p(1), p(2), p(3)],
            [
                { manifestId: 'ЦП!СПО!R1', programId: 'ПРГ-0001' },
                { manifestId: 'ЦП!СПО!R2', dropReason: 'нет аккредитации' },
            ],
        );
        expect(r.transferred.map((x) => x.programId)).toEqual(['ПРГ-0001']);
        expect(r.dropped).toEqual([{ manifestId: 'ЦП!СПО!R2', reason: 'нет аккредитации' }]);
        expect(r.unparsed.map((x) => x.id)).toEqual(['ЦП!СПО!R3']);
        expect(r.discrepancy).toBe(1);
    });

    it('расхождение 0, когда всё учтено', () => {
        const r = buildCoverageReport([p(1)], [{ manifestId: 'ЦП!СПО!R1', programId: 'ПРГ-0001' }]);
        expect(r.discrepancy).toBe(0);
    });

    it('считает неизвестные и повторные записи расхождением', () => {
        const r = buildCoverageReport(
            [p(1)],
            [
                { manifestId: 'ЦП!СПО!R1', programId: 'ПРГ-0001' },
                { manifestId: 'ЦП!СПО!R1', programId: 'ПРГ-0002' },
                { manifestId: 'ЦП!СПО!R9', programId: 'ПРГ-0003' },
            ],
        );
        expect(r.unknown).toEqual(['ЦП!СПО!R9']);
        expect(r.duplicates).toEqual(['ЦП!СПО!R1']);
        expect(r.discrepancy).toBe(2);
    });

    it('запись без ПРГ и без причины остаётся неразобранной', () => {
        const r = buildCoverageReport([p(1)], [{ manifestId: 'ЦП!СПО!R1' }]);
        expect(r.unparsed).toHaveLength(1);
    });
});
