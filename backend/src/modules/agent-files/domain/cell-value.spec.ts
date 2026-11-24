import { describe, expect, it } from 'vitest';
import { WorkspaceError } from './errors';
import { CellValue } from './cell-value';

describe('CellValue.from', () => {
    it('keeps numbers, booleans and plain text', () => {
        expect(CellValue.from(42)).toEqual({ kind: 'number', value: 42 });
        expect(CellValue.from(true)).toEqual({ kind: 'boolean', value: true });
        expect(CellValue.from('hello')).toEqual({ kind: 'text', value: 'hello' });
    });

    it('maps null to empty', () => {
        expect(CellValue.from(null)).toEqual({ kind: 'empty' });
    });

    it.each(['=SUM(A1:A2)', '+1+1', '-2+3', '@cmd', '=HYPERLINK("http://x")'])(
        'writes %s as text, not as a formula',
        (raw) => {
            expect(CellValue.from(raw)).toEqual({ kind: 'text', value: raw });
        },
    );

    it('creates a formula only from the explicit field', () => {
        expect(CellValue.from({ formula: 'SUM(A1:A2)' })).toEqual({
            kind: 'formula',
            formula: 'SUM(A1:A2)',
        });
        expect(CellValue.from({ formula: '=A1*2' })).toEqual({ kind: 'formula', formula: 'A1*2' });
    });

    it('rejects an empty formula and non-finite numbers', () => {
        expect(() => CellValue.from({ formula: ' = ' })).toThrow(WorkspaceError);
        expect(() => CellValue.from(Number.NaN)).toThrow(WorkspaceError);
        expect(() => CellValue.from(Number.POSITIVE_INFINITY)).toThrow(WorkspaceError);
    });

    it('rejects over-long text', () => {
        expect(() => CellValue.from('a'.repeat(32_768))).toThrow(WorkspaceError);
    });

    it('creates a date cell from {date}, keeping a plain date and normalizing date-time to UTC', () => {
        expect(CellValue.from({ date: '2026-11-23' })).toEqual({
            kind: 'date',
            value: '2026-11-23',
        });
        expect(CellValue.from({ date: '2026-11-23T13:30:00+03:00' })).toEqual({
            kind: 'date',
            value: '2026-11-23T10:30:00.000Z',
        });
    });

    it('rejects an invalid date', () => {
        expect(() => CellValue.from({ date: 'вчера' })).toThrow(WorkspaceError);
        expect(() => CellValue.from({ date: '2026-02-31' })).toThrow(WorkspaceError);
    });

    it('keeps an ISO-looking string as text', () => {
        expect(CellValue.from('2026-11-23')).toEqual({ kind: 'text', value: '2026-11-23' });
    });
});
