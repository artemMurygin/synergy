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
        'Момент формирования, ISO с часовым поясом: 2026-12-10T09:00:00+03:00. Отчёт за сутки перед этим моментом (МСК); вместе с date не передаётся',
    );

const dateSchema = reportDateSchema.describe(
    'Дата формирования (МСК): как запуск в 09:00 этого дня; без даты и at — текущий момент',
);

export const sendTestPersonalReportBodySchema = z
    .strictObject({
        departmentId: z.string().min(1).describe('ID отдела (любого, не только из белого списка)'),
        date: dateSchema.optional(),
        at: formedAtSchema.optional(),
        chatId: z
            .string()
            .regex(CHAT_ID_PATTERN, 'Expected an integer string')
            .optional()
            .describe(
                'ID чата Telegram строкой; по умолчанию тестовый чат из конфига (руководителю не отправляется)',
            ),
        dryRun: z.boolean().default(false).describe('true — только сформировать, не отправлять'),
        llm: z.boolean().default(true).describe('false — формулировки ошибок без LLM'),
        debug: z
            .boolean()
            .default(false)
            .describe('true — вернуть вход и ответ LLM по каждому сотруднику'),
    })
    .refine(notBothDateAndAt, NOT_BOTH_DATE_AND_AT);

export const sendTestPersonalReportSchema = sendTestPersonalReportBodySchema.transform(
    ({ chatId, ...rest }) => ({
        ...rest,
        chatId: chatId === undefined ? undefined : BigInt(chatId),
    }),
);

export type SendTestPersonalReportBody = z.infer<typeof sendTestPersonalReportSchema>;

export const runPersonalReportsSchema = z
    .strictObject({
        date: dateSchema.optional(),
        at: formedAtSchema.optional(),
        send: z
            .boolean()
            .describe(
                'false — посчитать и сохранить без отправки (база сравнения); true — как ежедневный запуск',
            ),
        departmentIds: z
            .array(z.string().min(1))
            .min(1)
            .optional()
            .describe('Отделы из белого списка; без поля — все'),
    })
    .refine(notBothDateAndAt, NOT_BOTH_DATE_AND_AT);

export type RunPersonalReportsBody = z.infer<typeof runPersonalReportsSchema>;

export const deletePersonalReportsQuerySchema = z
    .strictObject({
        from: reportDateSchema.describe(
            'Первая дата формирования отчёта (YYYY-MM-DD, включительно)',
        ),
        to: reportDateSchema.describe(
            'Последняя дата формирования отчёта (YYYY-MM-DD, включительно)',
        ),
        departmentId: z.string().min(1).optional().describe('Только отчёты этого отдела'),
    })
    .refine((query) => query.from <= query.to, 'from must not be later than to');

export type DeletePersonalReportsQuery = z.infer<typeof deletePersonalReportsQuerySchema>;
