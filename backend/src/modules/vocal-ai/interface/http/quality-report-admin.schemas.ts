import { z } from 'zod';

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const CHAT_ID_PATTERN = /^-?\d+$/;
const NOT_BOTH_DATE_AND_AT = 'Pass either date or at, not both';

const isCalendarDate = (value: string): boolean => {
    const parsed = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value);
};

const notBothDateAndAt = (body: { date?: string; at?: string }): boolean =>
    body.date === undefined || body.at === undefined;

const reportDateSchema = z
    .string()
    .regex(ISO_DATE_PATTERN, 'Expected YYYY-MM-DD')
    .refine(isCalendarDate, 'Invalid calendar date');

const formedAtSchema = z.iso
    .datetime({ offset: true })
    .describe(
        'Момент формирования, ISO с часовым поясом: 2026-12-10T00:00:00+03:00. Период — с 1-го числа месяца (МСК) по этот момент; вместе с date не передаётся',
    );

export const sendTestQualityReportBodySchema = z
    .strictObject({
        date: reportDateSchema
            .optional()
            .describe('Дата формирования (МСК): отчёт как при запуске в 09:00 этого дня'),
        at: formedAtSchema.optional(),
        chatId: z
            .string()
            .regex(CHAT_ID_PATTERN, 'Expected an integer string')
            .optional()
            .describe(
                'ID чата Telegram строкой; по умолчанию qualityReport.chatId (группа ежедневного отчёта)',
            ),
        dryRun: z.boolean().default(false).describe('true — только сформировать, не отправлять'),
    })
    .refine(notBothDateAndAt, NOT_BOTH_DATE_AND_AT);

export const sendTestQualityReportSchema = sendTestQualityReportBodySchema
    .default({ dryRun: false })
    .transform(({ chatId, ...rest }) => ({
        ...rest,
        chatId: chatId === undefined ? undefined : BigInt(chatId),
    }));

export type SendTestQualityReportBody = z.infer<typeof sendTestQualityReportSchema>;

export const runQualityReportSchema = z
    .strictObject({
        date: reportDateSchema
            .optional()
            .describe(
                'Дата формирования (МСК): как запуск в 09:00 этого дня; без поля — текущий момент',
            ),
        at: formedAtSchema.optional(),
        send: z
            .boolean()
            .describe(
                'false — посчитать и сохранить без отправки (база сравнения); true — как ежедневный запуск',
            ),
    })
    .refine(notBothDateAndAt, NOT_BOTH_DATE_AND_AT);

export type RunQualityReportBody = z.infer<typeof runQualityReportSchema>;

export const deleteQualityReportsQuerySchema = z
    .strictObject({
        from: reportDateSchema.describe(
            'Первая дата формирования отчёта (YYYY-MM-DD, включительно)',
        ),
        to: reportDateSchema.describe(
            'Последняя дата формирования отчёта (YYYY-MM-DD, включительно)',
        ),
    })
    .refine((query) => query.from <= query.to, 'from must not be later than to');

export type DeleteQualityReportsQuery = z.infer<typeof deleteQualityReportsQuerySchema>;
