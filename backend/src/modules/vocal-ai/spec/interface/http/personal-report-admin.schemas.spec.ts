import { describe, expect, it } from 'vitest';
import { zodToOpenApi } from '../../../../../shared/http/zod-openapi';
import {
    deletePersonalReportsQuerySchema,
    runPersonalReportsSchema,
    sendTestPersonalReportSchema,
} from '../../../interface/http/personal-report-admin.schemas';

describe('sendTestPersonalReportSchema', () => {
    it('минимальное тело: отдел, отправка с LLM, без отладки', () => {
        expect(sendTestPersonalReportSchema.parse({ departmentId: 'd1' })).toEqual({
            departmentId: 'd1',
            dryRun: false,
            llm: true,
            debug: false,
            chatId: undefined,
        });
    });

    it('chatId строкой превращается в bigint', () => {
        expect(
            sendTestPersonalReportSchema.parse({
                departmentId: 'd1',
                date: '2026-12-05',
                chatId: '-5435298211',
                dryRun: true,
                llm: false,
                debug: true,
            }),
        ).toEqual({
            departmentId: 'd1',
            date: '2026-12-05',
            chatId: -5435298211n,
            dryRun: true,
            llm: false,
            debug: true,
        });
    });

    it.each([
        {},
        { departmentId: '' },
        { departmentId: 'd1', date: '2026-02-30' },
        { departmentId: 'd1', date: '2026-12-05', at: '2026-12-05T09:00:00+03:00' },
        { departmentId: 'd1', at: '2026-12-05T09:00:00' },
        { departmentId: 'd1', chatId: 'abc' },
        { departmentId: 'd1', chatId: -5435298211 },
        { departmentId: 'd1', unknown: 1 },
    ])('отклоняет %o', (body) => {
        expect(sendTestPersonalReportSchema.safeParse(body).success).toBe(false);
    });
});

describe('runPersonalReportsSchema', () => {
    it('send обязателен', () => {
        expect(runPersonalReportsSchema.safeParse({}).success).toBe(false);
        expect(runPersonalReportsSchema.parse({ send: false })).toEqual({ send: false });
    });

    it('принимает дату и список отделов', () => {
        expect(
            runPersonalReportsSchema.parse({
                date: '2026-12-10',
                send: true,
                departmentIds: ['d1'],
            }),
        ).toEqual({ date: '2026-12-10', send: true, departmentIds: ['d1'] });
    });

    it.each([
        { send: true, date: '2026-12-10', at: '2026-12-10T09:00:00+03:00' },
        { send: true, departmentIds: [] },
        { send: true, date: '10.12.2026' },
    ])('отклоняет %o', (body) => {
        expect(runPersonalReportsSchema.safeParse(body).success).toBe(false);
    });
});

describe('deletePersonalReportsQuerySchema', () => {
    it('принимает интервал и необязательный отдел', () => {
        expect(
            deletePersonalReportsQuerySchema.parse({ from: '2026-12-08', to: '2026-12-09' }),
        ).toEqual({ from: '2026-12-08', to: '2026-12-09' });
        expect(
            deletePersonalReportsQuerySchema.parse({
                from: '2026-12-08',
                to: '2026-12-08',
                departmentId: 'd1',
            }),
        ).toEqual({ from: '2026-12-08', to: '2026-12-08', departmentId: 'd1' });
    });

    it.each([
        { from: '2026-12-09', to: '2026-12-08' },
        { from: '2026-12-08' },
        { from: '2026-12-08', to: '2026-02-30' },
    ])('отклоняет %o', (query) => {
        expect(deletePersonalReportsQuerySchema.safeParse(query).success).toBe(false);
    });
});

describe('OpenAPI', () => {
    it('схемы описываются без ошибок', () => {
        expect(() => zodToOpenApi(runPersonalReportsSchema)).not.toThrow();
        expect(() => zodToOpenApi(deletePersonalReportsQuerySchema)).not.toThrow();
    });
});
