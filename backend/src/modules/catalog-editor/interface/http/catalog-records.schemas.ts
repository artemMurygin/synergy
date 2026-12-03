import { z } from 'zod';
import {
    COURSE_TARIFFS,
    EXAM_KINDS,
    COURSE_PRICE_KINDS,
    PROGRAM_PRICE_KINDS,
    PROGRAM_PRICE_PERIODS,
} from '../../domain/catalog-edit';
import { PRICE_AMOUNT_MAX } from '../../domain/price-amount';

const version = z.number().int().min(1);
const text = z.string().nullable().optional();
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Идентификатор организации или проекта; пустая строка - «нет значения». */
const uuidField = z
    .string()
    .trim()
    .refine((v) => v === '' || UUID_PATTERN.test(v), { message: 'ожидается идентификатор (UUID)' })
    .nullable()
    .optional();

/** Сумма в рублях: 0..9 999 999 999,99, не больше двух знаков (те же правила, что у `PriceAmount`). */
const amount = z
    .number()
    .min(0)
    .max(PRICE_AMOUNT_MAX)
    .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, {
        message: 'не больше двух знаков после запятой',
    });

export const listRecordsQuerySchema = z
    .object({
        kind: z.enum(['program', 'course']),
        q: z.string().trim().min(1).optional(),
        level: z.string().min(1).optional(),
        courseKind: z.string().min(1).optional(),
        organisation: z.string().min(1).optional(),
        studyFormat: z.string().min(1).optional(),
        sort: z.enum(['source_id', 'title', 'updated_at']).default('source_id'),
        page: z.coerce.number().int().min(1).default(1),
        pageSize: z.coerce.number().int().min(1).max(100).default(50),
    })
    .superRefine((query, ctx) => {
        if (query.kind === 'course' && query.level !== undefined) {
            ctx.addIssue({
                code: 'custom',
                path: ['level'],
                message: 'level: только для программ',
            });
        }
        if (query.kind === 'program' && query.courseKind !== undefined) {
            ctx.addIssue({
                code: 'custom',
                path: ['courseKind'],
                message: 'courseKind: только для курсов',
            });
        }
    });
export type ListRecordsQuery = z.infer<typeof listRecordsQuerySchema>;

const info = z.record(z.string(), z.string().nullable());

/** Поля программы и курса; лишние для вида записи отсекает домен. */
const recordFields = {
    specialization: text,
    direction: text,
    profile: text,
    faculty: text,
    directionCode: text,
    level: text,
    governmentSupport: z.boolean().optional(),
    organisationId: uuidField,
    qualificationProjectId: uuidField,
    qualificationDiploma: text,
    name: text,
    courseKind: text,
    document: text,
    presentation: text,
    curriculum: text,
    notes: text,
};

export const createRecordBodySchema = z.object({
    kind: z.enum(['program', 'course']),
    ...recordFields,
    info: info.optional(),
});
export type CreateRecordBody = z.infer<typeof createRecordBodySchema>;

export const patchRecordBodySchema = z.object({ version, ...recordFields, info: info.optional() });
export type PatchRecordBody = z.infer<typeof patchRecordBodySchema>;

export const versionQuerySchema = z.object({ version: z.coerce.number().int().min(1) });
export type VersionQuery = z.infer<typeof versionQuerySchema>;

const offerFields = {
    studyFormat: text,
    admissionBase: text,
    tariff: z
        .enum(COURSE_TARIFFS as [string, ...string[]])
        .nullable()
        .optional(),
    duration: text,
    hours: z.number().int().min(1).nullable().optional(),
    notes: text,
};
export const offerBodySchema = z.object({ version, ...offerFields });
export type OfferBody = z.infer<typeof offerBodySchema>;

const priceKinds = [...PROGRAM_PRICE_KINDS, ...COURSE_PRICE_KINDS] as [string, ...string[]];
export const addPriceBodySchema = z.object({
    version,
    period: z.enum(PROGRAM_PRICE_PERIODS).nullable().optional(),
    kind: z.enum(priceKinds),
    amount,
});
export const patchPriceBodySchema = z.object({
    version,
    period: z.enum(PROGRAM_PRICE_PERIODS).nullable().optional(),
    kind: z.enum(priceKinds).optional(),
    amount: amount.optional(),
});
export type AddPriceBody = z.infer<typeof addPriceBodySchema>;
export type PatchPriceBody = z.infer<typeof patchPriceBodySchema>;

export const addExamBodySchema = z.object({
    version,
    admissionBase: text,
    kind: z.enum(EXAM_KINDS),
    text: z.string(),
});
export const patchExamBodySchema = z.object({
    version,
    admissionBase: text,
    kind: z.enum(EXAM_KINDS).optional(),
    text: z.string().optional(),
});
export type AddExamBody = z.infer<typeof addExamBodySchema>;
export type PatchExamBody = z.infer<typeof patchExamBodySchema>;
