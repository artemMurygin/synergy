import { z } from 'zod';

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const CHAT_ID_PATTERN = /^-?\d+$/;

const isCalendarDate = (value: string): boolean => {
    const parsed = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value);
};

const reportDateSchema = z
    .string()
    .regex(ISO_DATE_PATTERN, 'Expected YYYY-MM-DD')
    .refine(isCalendarDate, 'Invalid calendar date');

export const sendTestQualityReportBodySchema = z.strictObject({
    date: reportDateSchema
        .optional()
        .describe('Дата формирования (МСК): отчёт как при запуске в 09:00 этого дня'),
    chatId: z
        .string()
        .regex(CHAT_ID_PATTERN, 'Expected an integer string')
        .optional()
        .describe(
            'ID чата Telegram строкой; по умолчанию qualityReport.chatId (группа ежедневного отчёта)',
        ),
    dryRun: z.boolean().default(false).describe('true — только сформировать, не отправлять'),
});

export const sendTestQualityReportSchema = sendTestQualityReportBodySchema
    .default({ dryRun: false })
    .transform(({ chatId, ...rest }) => ({
        ...rest,
        chatId: chatId === undefined ? undefined : BigInt(chatId),
    }));

export type SendTestQualityReportBody = z.infer<typeof sendTestQualityReportSchema>;

export const runQualityReportSchema = z.strictObject({
    date: reportDateSchema
        .optional()
        .describe(
            'Дата формирования (МСК): как запуск в 09:00 этого дня; без поля — текущий момент',
        ),
    send: z
        .boolean()
        .describe(
            'false — посчитать и сохранить без отправки (база сравнения); true — как ежедневный запуск',
        ),
});

export type RunQualityReportBody = z.infer<typeof runQualityReportSchema>;
