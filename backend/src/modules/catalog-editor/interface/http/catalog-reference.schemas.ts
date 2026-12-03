import { z } from 'zod';
import { DICTIONARY_KINDS, type DictionaryKind } from '../../domain/dictionary-entry';

const version = z.number().int().min(1);
const text = z.string().nullable().optional();

/** Имена справочников в пути запроса -> виды справочников домена. */
export const DICTIONARY_SLUGS: Readonly<Record<string, DictionaryKind>> = {
    'program-levels': 'program_level',
    'study-formats': 'study_format',
    'admission-bases': 'admission_base',
    'course-kinds': 'course_kind',
};

export const createOrganisationBodySchema = z.object({ name: z.string() });
export const patchOrganisationBodySchema = z.object({ version, name: z.string().optional() });
export type CreateOrganisationBody = z.infer<typeof createOrganisationBodySchema>;
export type PatchOrganisationBody = z.infer<typeof patchOrganisationBodySchema>;

const projectFields = {
    faculty: text,
    intro: text,
    price: z.number().min(0).nullable().optional(),
    paymentOptions: text,
    duration: text,
    presentation: text,
    curriculum: text,
    shortDescription: text,
    notes: text,
};
export const createProjectBodySchema = z.object({ name: z.string(), ...projectFields });
export const patchProjectBodySchema = z.object({
    version,
    name: z.string().optional(),
    ...projectFields,
});
export type CreateProjectBody = z.infer<typeof createProjectBodySchema>;
export type PatchProjectBody = z.infer<typeof patchProjectBodySchema>;

const groups = z.array(z.string());
export const createDictionaryBodySchema = z.object({
    code: z.string(),
    name: z.string(),
    sortOrder: z.number().int().optional(),
    groups: groups.optional(),
});
export const patchDictionaryBodySchema = z.object({
    version,
    code: z.string().optional(),
    name: z.string().optional(),
    sortOrder: z.number().int().optional(),
    groups: groups.optional(),
});
export type CreateDictionaryBody = z.infer<typeof createDictionaryBodySchema>;
export type PatchDictionaryBody = z.infer<typeof patchDictionaryBodySchema>;

export const versionQuerySchema = z.object({ version: z.coerce.number().int().min(1) });
export type VersionQuery = z.infer<typeof versionQuerySchema>;

export const impactQuerySchema = z.object({
    entity: z.enum([...DICTIONARY_KINDS, 'organisation']),
    id: z.string().min(1),
});
export type ImpactQuery = z.infer<typeof impactQuerySchema>;
