import { describe, expect, it } from 'vitest';
import { zodToOpenApi } from '../../../../../shared/http/zod-openapi';
import {
    runQualityReportSchema,
    sendTestQualityReportBodySchema,
    sendTestQualityReportSchema,
} from '../../../interface/http/quality-report-admin.schemas';

describe('sendTestQualityReportSchema', () => {
    it('пустое тело: без даты и чата, отправка', () => {
        expect(sendTestQualityReportSchema.parse(undefined)).toEqual({
            dryRun: false,
            chatId: undefined,
        });
        expect(sendTestQualityReportSchema.parse({})).toEqual({ dryRun: false, chatId: undefined });
    });

    it('chatId строкой превращается в bigint', () => {
        expect(
            sendTestQualityReportSchema.parse({
                date: '2026-12-05',
                chatId: '-5435298211',
                dryRun: true,
            }),
        ).toEqual({ date: '2026-12-05', chatId: -5435298211n, dryRun: true });
    });

    it.each([
        { date: '2026-13-01' },
        { date: '2026-02-30' },
        { date: '05.12.2026' },
        { chatId: 'abc' },
        { chatId: -5435298211 },
        { dryRun: 'yes' },
        { unknown: 1 },
    ])('отклоняет %o', (body) => {
        expect(sendTestQualityReportSchema.safeParse(body).success).toBe(false);
    });

    it('схема тела переводится в OpenAPI для Swagger', () => {
        expect(() => zodToOpenApi(sendTestQualityReportBodySchema)).not.toThrow();
    });

    describe('runQualityReportSchema', () => {
        it('send обязателен, date необязательна', () => {
            expect(runQualityReportSchema.parse({ send: false })).toEqual({ send: false });
            expect(runQualityReportSchema.parse({ date: '2026-12-08', send: true })).toEqual({
                date: '2026-12-08',
                send: true,
            });
        });

        it.each([{}, { send: 'no' }, { send: false, date: '2026-02-30' }, { send: false, x: 1 }])(
            'отклоняет %o',
            (body) => {
                expect(runQualityReportSchema.safeParse(body).success).toBe(false);
            },
        );

        it('переводится в OpenAPI для Swagger', () => {
            expect(() => zodToOpenApi(runQualityReportSchema)).not.toThrow();
        });
    });
});
