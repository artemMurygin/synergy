import { sql, type DatabasePool } from 'slonik';
import { z } from 'zod';
import type { CatalogId } from '../../domain/catalog-id';
import type { SectionValue } from '../../domain/details/catalog-details';
import type { DetailsEntity, DetailsSection } from '../../domain/details/details-sections';
import {
    CatalogDetailsQueryPort,
    type SectionGroup,
    type SectionsById,
} from '../../domain/ports/catalog-details-query.port';

const nullableText = z.string().nullable();
const numeric = z.coerce.number();

const idRow = z.object({ source_id: z.string(), id: z.string() });

const programOverviewRow = z.object({
    id: z.string(),
    source_id: z.string(),
    direction: nullableText,
    profile: nullableText,
    level: nullableText,
    organisation: nullableText,
    faculty: nullableText,
    direction_code: nullableText,
    government_support: z.boolean(),
    qualification_diploma: nullableText,
    specialization: nullableText,
    notes: nullableText,
    organisation_notes: nullableText,
});

const courseOverviewRow = z.object({
    id: z.string(),
    source_id: z.string(),
    name: z.string(),
    kind: nullableText,
    organisation: nullableText,
    direction: nullableText,
    document: nullableText,
    notes: nullableText,
    organisation_notes: nullableText,
});

const programPriceRow = z.object({
    program_id: z.string(),
    offer_id: z.string(),
    study_format: z.string(),
    admission_base: nullableText,
    duration: nullableText,
    notes: nullableText,
    period: z.enum(['first_year', 'next_years']).nullable(),
    kind: z.enum(['standard', 'job_guarantee']).nullable(),
    amount: numeric.nullable(),
});

const coursePriceRow = z.object({
    course_id: z.string(),
    offer_id: z.string(),
    tariff: z.string(),
    study_format: nullableText,
    duration: nullableText,
    hours: z.number().int().nullable(),
    notes: nullableText,
    kind: z.enum(['full', 'installment', 'lump_sum']).nullable(),
    amount: numeric.nullable(),
});

const examRow = z.object({
    program_id: z.string(),
    admission_base: nullableText,
    kind: z.string(),
    text: z.string(),
});

const qualificationRow = z.object({
    program_id: z.string(),
    name: z.string(),
    price: numeric.nullable(),
    payment_options: nullableText,
    duration: nullableText,
    brief: nullableText,
    faculty: nullableText,
    intro_speech: nullableText,
    notes: nullableText,
    curriculum: nullableText,
    presentation: nullableText,
});

const documentsRow = z.object({
    id: z.string(),
    curriculum: nullableText,
    presentation: nullableText,
});

const PROGRAM_TEXT_COLUMNS = [
    'about',
    'disciplines',
    'careers',
    'practice',
    'teachers',
    'advantages',
    'alumni',
    'study_process',
    'graduation',
    'facilities',
    'extra',
    'goals',
    'teaching_career',
    'academic_degree',
    'freshman_kit',
] as const;

const COURSE_TEXT_COLUMNS = [
    'about',
    'audience',
    'disciplines',
    'practice',
    'teachers',
    'advantages',
    'study_process',
    'goals',
    'alumni',
    'faq',
    'admission_documents',
] as const;

type Sections = Partial<Record<DetailsSection, SectionValue>>;

function sectionsFor(result: SectionsById, id: string): Sections {
    let sections = result.get(id);
    if (!sections) {
        sections = {};
        result.set(id, sections);
    }
    return sections;
}

function hasText(value: string | null): value is string {
    return value !== null && value.trim() !== '';
}

/** Slonik-реализация деталей записей каталога: один запрос на группу для всех записей (D10). */
export class CatalogDetailsQuery extends CatalogDetailsQueryPort {
    constructor(private readonly pool: DatabasePool) {
        super();
    }

    async resolveIds(
        entity: DetailsEntity,
        ids: readonly CatalogId[],
    ): Promise<Map<string, string>> {
        const result = new Map<string, string>();
        const sourceIds = ids.filter((id) => id.entity === entity).map((id) => id.sourceId);
        if (sourceIds.length === 0) return result;
        const table = sql.identifier([entity === 'program' ? 'programs' : 'courses']);
        const rows = await this.pool.any(sql.type(idRow)`
            SELECT source_id, id::text AS id
            FROM ${table}
            WHERE source_id = ANY(${sql.array(sourceIds, 'text')})
        `);
        for (const row of rows) result.set(row.source_id, row.id);
        return result;
    }

    async loadSections(
        entity: DetailsEntity,
        ids: readonly string[],
        groups: readonly SectionGroup[],
    ): Promise<SectionsById> {
        const result: SectionsById = new Map();
        if (ids.length === 0) return result;
        for (const group of new Set(groups)) {
            switch (group) {
                case 'overview':
                    await this.loadOverview(entity, ids, result);
                    break;
                case 'prices':
                    await (entity === 'program'
                        ? this.loadProgramPrices(ids, result)
                        : this.loadCoursePrices(ids, result));
                    break;
                case 'exams':
                    if (entity === 'program') await this.loadExams(ids, result);
                    break;
                case 'texts':
                    await this.loadTexts(entity, ids, result);
                    break;
                case 'qualification':
                    if (entity === 'program') await this.loadQualification(ids, result);
                    break;
                case 'documents':
                    await this.loadDocuments(entity, ids, result);
                    break;
            }
        }
        return result;
    }

    private async loadOverview(
        entity: DetailsEntity,
        ids: readonly string[],
        result: SectionsById,
    ): Promise<void> {
        const idArray = sql.array(ids, 'uuid');
        if (entity === 'program') {
            const rows = await this.pool.any(sql.type(programOverviewRow)`
                SELECT p.id::text AS id, p.source_id, p.direction, p.profile,
                       l.name AS level, o.name AS organisation, p.faculty, p.direction_code,
                       p.has_government_support AS government_support, p.qualification_diploma,
                       p.specialization, p.notes, o.notes AS organisation_notes
                FROM programs p
                LEFT JOIN program_levels l ON l.id = p.program_level_id
                LEFT JOIN organisation o ON o.id = p.organization_id
                WHERE p.id = ANY(${idArray})
            `);
            for (const row of rows) {
                const title = [row.direction, row.profile].filter(hasText).join(' ');
                sectionsFor(result, row.id).overview = {
                    source_id: row.source_id,
                    title,
                    direction: row.direction,
                    profile: row.profile,
                    specialization: row.specialization,
                    level: row.level,
                    organisation: row.organisation,
                    notes: row.notes,
                    organisation_notes: row.organisation_notes,
                    faculty: row.faculty,
                    direction_code: row.direction_code,
                    government_support: row.government_support,
                    qualification_diploma: row.qualification_diploma,
                };
            }
            return;
        }
        const rows = await this.pool.any(sql.type(courseOverviewRow)`
            SELECT c.id::text AS id, c.source_id, c.name, k.name AS kind,
                   o.name AS organisation, c.direction, c.document,
                   c.notes, o.notes AS organisation_notes
            FROM courses c
            LEFT JOIN course_kinds k ON k.id = c.course_kind_id
            LEFT JOIN organisation o ON o.id = c.organization_id
            WHERE c.id = ANY(${idArray})
        `);
        for (const row of rows) {
            sectionsFor(result, row.id).overview = {
                source_id: row.source_id,
                name: row.name,
                kind: row.kind,
                organisation: row.organisation,
                direction: row.direction,
                document: row.document,
                notes: row.notes,
                organisation_notes: row.organisation_notes,
            };
        }
    }

    private async loadProgramPrices(ids: readonly string[], result: SectionsById): Promise<void> {
        const rows = await this.pool.any(sql.type(programPriceRow)`
            SELECT po.program_id::text AS program_id, po.id::text AS offer_id,
                   sf.name AS study_format, ab.name AS admission_base, po.duration, po.notes,
                   pr.period, pr.kind, pr.amount
            FROM program_offers po
            JOIN study_formats sf ON sf.id = po.study_format_id
            LEFT JOIN admission_bases ab ON ab.id = po.admission_base_id
            LEFT JOIN offer_prices pr ON pr.offer_id = po.id
            WHERE po.program_id = ANY(${sql.array(ids, 'uuid')})
            ORDER BY po.program_id, sf.id, ab.id NULLS LAST, pr.period, pr.kind
        `);
        const offers = new Map<
            string,
            { programId: string; value: Record<string, SectionValue> }
        >();
        for (const row of rows) {
            let offer = offers.get(row.offer_id);
            if (!offer) {
                offer = {
                    programId: row.program_id,
                    value: {
                        study_format: row.study_format,
                        admission_base: row.admission_base,
                        duration: row.duration,
                        notes: row.notes,
                        prices: {},
                    },
                };
                offers.set(row.offer_id, offer);
                const sections = sectionsFor(result, row.program_id);
                const list = (sections.prices as SectionValue[] | undefined) ?? [];
                list.push(offer.value);
                sections.prices = list;
            }
            if (row.period && row.kind && row.amount !== null) {
                const prices = offer.value.prices as Record<string, Record<string, SectionValue>>;
                (prices[row.period] ??= {})[row.kind] = row.amount;
            }
        }
    }

    private async loadCoursePrices(ids: readonly string[], result: SectionsById): Promise<void> {
        const rows = await this.pool.any(sql.type(coursePriceRow)`
            SELECT co.course_id::text AS course_id, co.id::text AS offer_id, co.tariff,
                   sf.name AS study_format, co.duration, co.hours, co.notes,
                   cp.kind, cp.amount
            FROM course_offers co
            LEFT JOIN study_formats sf ON sf.id = co.study_format_id
            LEFT JOIN course_prices cp ON cp.course_offer_id = co.id
            WHERE co.course_id = ANY(${sql.array(ids, 'uuid')})
            ORDER BY co.course_id, co.tariff, sf.id NULLS LAST, cp.kind
        `);
        const offers = new Map<string, Record<string, SectionValue>>();
        for (const row of rows) {
            let offer = offers.get(row.offer_id);
            if (!offer) {
                offer = {
                    tariff: row.tariff,
                    study_format: row.study_format,
                    duration: row.duration,
                    hours: row.hours,
                    notes: row.notes,
                    prices: {},
                };
                offers.set(row.offer_id, offer);
                const sections = sectionsFor(result, row.course_id);
                const list = (sections.prices as SectionValue[] | undefined) ?? [];
                list.push(offer);
                sections.prices = list;
            }
            if (row.kind && row.amount !== null) {
                (offer.prices as Record<string, SectionValue>)[row.kind] = row.amount;
            }
        }
    }

    private async loadExams(ids: readonly string[], result: SectionsById): Promise<void> {
        const rows = await this.pool.any(sql.type(examRow)`
            SELECT e.program_id::text AS program_id, ab.name AS admission_base, e.kind, e.text
            FROM program_exams e
            LEFT JOIN admission_bases ab ON ab.id = e.admission_base_id
            WHERE e.program_id = ANY(${sql.array(ids, 'uuid')})
            ORDER BY e.program_id, ab.id NULLS LAST, e.kind
        `);
        for (const row of rows) {
            const sections = sectionsFor(result, row.program_id);
            const list = (sections.exams as SectionValue[] | undefined) ?? [];
            list.push({ admission_base: row.admission_base, kind: row.kind, text: row.text });
            sections.exams = list;
        }
    }

    private async loadTexts(
        entity: DetailsEntity,
        ids: readonly string[],
        result: SectionsById,
    ): Promise<void> {
        const isProgram = entity === 'program';
        const columns = isProgram ? PROGRAM_TEXT_COLUMNS : COURSE_TEXT_COLUMNS;
        const shape = z.object({
            id: z.string(),
            ...Object.fromEntries(columns.map((c) => [c, nullableText])),
        });
        const select = sql.join(
            columns.map((c) => sql.identifier(['i', c])),
            sql.fragment`, `,
        );
        const idArray = sql.array(ids, 'uuid');
        const rows = isProgram
            ? await this.pool.any(sql.type(shape)`
                SELECT t.id::text AS id, ${select}
                FROM programs t JOIN program_info i ON i.id = t.program_info_id
                WHERE t.id = ANY(${idArray})
            `)
            : await this.pool.any(sql.type(shape)`
                SELECT t.id::text AS id, ${select}
                FROM courses t JOIN course_info i ON i.id = t.course_info_id
                WHERE t.id = ANY(${idArray})
            `);
        for (const row of rows) {
            const record = row as Record<string, string | null>;
            for (const column of columns) {
                const value = record[column];
                if (hasText(value ?? null)) sectionsFor(result, row.id)[column] = value;
            }
        }
    }

    private async loadQualification(ids: readonly string[], result: SectionsById): Promise<void> {
        const rows = await this.pool.any(sql.type(qualificationRow)`
            SELECT p.id::text AS program_id, q.faculty, q.name, q.intro_speech, q.price,
                   q.payment_options, q.duration, q.brief, q.notes, q.curriculum, q.presentation
            FROM programs p JOIN qualification_project q ON q.id = p.qualification_project_id
            WHERE p.id = ANY(${sql.array(ids, 'uuid')})
        `);
        for (const row of rows) {
            sectionsFor(result, row.program_id).qualification = {
                faculty: row.faculty,
                name: row.name,
                intro_speech: row.intro_speech,
                price: row.price,
                payment_options: row.payment_options,
                duration: row.duration,
                brief: row.brief,
                notes: row.notes,
                curriculum: row.curriculum,
                presentation: row.presentation,
            };
        }
    }

    private async loadDocuments(
        entity: DetailsEntity,
        ids: readonly string[],
        result: SectionsById,
    ): Promise<void> {
        const idArray = sql.array(ids, 'uuid');
        const rows =
            entity === 'program'
                ? await this.pool.any(sql.type(documentsRow)`
                    SELECT id::text AS id, curriculum, product_presentation AS presentation
                    FROM programs WHERE id = ANY(${idArray})
                `)
                : await this.pool.any(sql.type(documentsRow)`
                    SELECT id::text AS id, curriculum, product_presentation AS presentation
                    FROM courses WHERE id = ANY(${idArray})
                `);
        for (const row of rows) {
            const documents: Record<string, SectionValue> = {};
            if (hasText(row.curriculum)) documents.curriculum = row.curriculum;
            if (hasText(row.presentation)) documents.presentation = row.presentation;
            if (Object.keys(documents).length > 0)
                sectionsFor(result, row.id).documents = documents;
        }
    }
}
