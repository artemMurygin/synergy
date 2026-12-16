import { IdleTransactionTimeoutError, InvalidInputError, StatementTimeoutError } from 'slonik';
import { describe, expect, it } from 'vitest';
import { AnalyticsQueryError } from '../../../domain/errors';
import {
    toAnalyticsCell,
    toAnalyticsQueryError,
} from '../../../infrastructure/persistence/analytics-cell';

const OID = { date: 1082, timestamp: 1114, timestamptz: 1184, jsonb: 3802 };
const MAX = 300;

describe('toAnalyticsCell', () => {
    it('keeps null, boolean, number and short string', () => {
        expect(toAnalyticsCell(null, MAX)).toBeNull();
        expect(toAnalyticsCell(true, MAX)).toBe(true);
        expect(toAnalyticsCell(7, MAX)).toBe(7);
        expect(toAnalyticsCell('abc', MAX)).toBe('abc');
    });

    it('formats date as YYYY-MM-DD from string or Date', () => {
        expect(toAnalyticsCell('2026-05-01', MAX, OID.date)).toBe('2026-05-01');
        expect(toAnalyticsCell(new Date('2026-05-01T00:00:00Z'), MAX, OID.date)).toBe('2026-05-01');
        expect(toAnalyticsCell(Date.UTC(2026, 4, 1), MAX, OID.date)).toBe('2026-05-01');
    });

    it('formats timestamptz and timestamp as ISO from number or Date', () => {
        const ms = Date.UTC(2026, 4, 1, 10, 30, 0);
        expect(toAnalyticsCell(ms, MAX, OID.timestamptz)).toBe('2026-05-01T10:30:00.000Z');
        expect(toAnalyticsCell(new Date(ms), MAX, OID.timestamp)).toBe('2026-05-01T10:30:00.000Z');
    });

    it('converts bigint to number', () => {
        expect(toAnalyticsCell(12n, MAX)).toBe(12);
    });

    it('converts numeric string to number', () => {
        expect(toAnalyticsCell('12.5', MAX, 1700)).toBe(12.5);
    });

    it('serialises jsonb and arrays as JSON text', () => {
        expect(toAnalyticsCell({ a: 1 }, MAX, OID.jsonb)).toBe('{"a":1}');
        expect(toAnalyticsCell(['x', 2], MAX)).toBe('["x",2]');
    });

    it('truncates long strings with ellipsis', () => {
        const cell = toAnalyticsCell('я'.repeat(400), MAX);
        expect(cell).toBe(`${'я'.repeat(MAX)}…`);
    });

    it('truncates long JSON text too', () => {
        const cell = toAnalyticsCell({ t: 'x'.repeat(500) }, MAX);
        expect(typeof cell === 'string' && cell.length).toBe(MAX + 1);
    });
});

describe('toAnalyticsQueryError', () => {
    const pg = (code: string, message: string): Error =>
        Object.assign(new Error(message), { code });

    it('maps 57014 to timeout', () => {
        const mapped = toAnalyticsQueryError(
            pg('57014', 'canceling statement due to statement timeout'),
        );
        expect(mapped).toBeInstanceOf(AnalyticsQueryError);
        expect(mapped).toMatchObject({ reason: 'timeout', message: 'превышено время запроса' });
    });

    it('maps 42xxx to invalid with server text', () => {
        const mapped = toAnalyticsQueryError(pg('42703', 'column "foo" does not exist'));
        expect(mapped).toMatchObject({ reason: 'invalid', message: 'column "foo" does not exist' });
    });

    it('maps 22xxx to invalid', () => {
        const mapped = toAnalyticsQueryError(pg('22012', 'division by zero'));
        expect(mapped).toMatchObject({ reason: 'invalid', message: 'division by zero' });
    });

    it('finds the code in the cause chain', () => {
        const wrapped = Object.assign(new Error('wrapper postgres://u:p@host/db'), {
            cause: pg('42703', 'column "foo" does not exist'),
        });
        expect(toAnalyticsQueryError(wrapped)).toMatchObject({
            reason: 'invalid',
            message: 'column "foo" does not exist',
        });
    });

    it.each(['21000', '0A000', '54001', '25006', '42P01', '2201B'])(
        'maps query error %s to invalid',
        (code) => {
            const mapped = toAnalyticsQueryError(pg(code, 'server says no'));
            expect(mapped).toBeInstanceOf(AnalyticsQueryError);
            expect(mapped).toMatchObject({ reason: 'invalid', message: 'server says no' });
        },
    );

    it('maps lock timeout 55P03 to timeout', () => {
        expect(toAnalyticsQueryError(pg('55P03', 'lock timeout'))).toMatchObject({
            reason: 'timeout',
        });
    });

    it.each(['53300', '53200', '53100', '28P01', '3D000', '58000', 'XX000', '08006', '57P01'])(
        'passes infrastructure error %s through unchanged',
        (code) => {
            const other = pg(code, 'infrastructure failure');
            expect(toAnalyticsQueryError(other)).toBe(other);
        },
    );

    it('passes system errno codes through unchanged', () => {
        const errno = pg('EPIPE', 'write EPIPE');
        expect(toAnalyticsQueryError(errno)).toBe(errno);
    });

    it('maps Slonik InvalidInputError (22P02 without code) to invalid', () => {
        const mapped = toAnalyticsQueryError(
            new InvalidInputError('invalid input syntax for type date: "вчера"'),
        );
        expect(mapped).toMatchObject({
            reason: 'invalid',
            message: 'invalid input syntax for type date: "вчера"',
        });
    });

    it('maps Slonik timeout errors to timeout by class', () => {
        const cause = pg('57014', 'canceling statement due to statement timeout');
        expect(toAnalyticsQueryError(new StatementTimeoutError(cause))).toMatchObject({
            reason: 'timeout',
            message: 'превышено время запроса',
        });
        expect(toAnalyticsQueryError(new IdleTransactionTimeoutError(cause))).toMatchObject({
            reason: 'timeout',
        });
    });

    it('does not treat a foreign class named like a timeout as timeout', () => {
        class StatementTimeoutError extends Error {}
        const foreign = new StatementTimeoutError('not slonik');
        expect(toAnalyticsQueryError(foreign)).toBe(foreign);
    });

    it('survives null-prototype objects in the cause chain', () => {
        const bare = { __proto__: null };
        const odd = Object.assign(new Error('wrapper'), { cause: bare });
        expect(toAnalyticsQueryError(odd)).toBe(odd);
    });

    it('passes plain errors through unchanged', () => {
        const plain = new Error('boom');
        expect(toAnalyticsQueryError(plain)).toBe(plain);
    });
});
