import { sql, type DatabasePool } from 'slonik';
import { z } from 'zod';
import type { CatalogId } from '../../domain/catalog-id';
import type {
    CoursePrice,
    CourseOffer,
    ProgramOffer,
    ProgramPrice,
} from '../../domain/offers/catalog-offers';
import type { RawDocuments } from '../../domain/offers/parse-documents';
import {
    CatalogOffersQueryPort,
    type RawCatalogOffers,
} from '../../domain/ports/catalog-offers-query.port';

const nullableText = z.string().nullable();
const nullableNumber = z.coerce.number().nullable();

const programHeadRow = z.object({
    id: z.string(),
    title: z.string(),
    curriculum: nullableText,
    presentation: nullableText,
    q_curriculum: nullableText,
    q_presentation: nullableText,
});

const courseHeadRow = z.object({
    id: z.string(),
    title: z.string(),
    curriculum: nullableText,
    presentation: nullableText,
});

const programPriceRow = z.object({
    offer_id: z.string(),
    study_format: nullableText,
    admission_base: nullableText,
    duration: nullableText,
    notes: nullableText,
    period: nullableText,
    kind: nullableText,
    amount: nullableNumber,
});

const coursePriceRow = z.object({
    offer_id: z.string(),
    tariff: z.string(),
    study_format: nullableText,
    duration: nullableText,
    hours: z.coerce.number().nullable(),
    notes: nullableText,
    kind: nullableText,
    amount: nullableNumber,
});

const PROGRAM_TITLE = sql.fragment`concat_ws(' — ', nullif(btrim(p.direction), ''), nullif(btrim(p.profile), ''))`;

function documents(entries: Partial<Record<keyof RawDocuments, string | null>>): RawDocuments {
    const result: Record<string, string> = {};
    for (const [key, value] of Object.entries(entries)) {
        if (value !== null && value.trim() !== '') result[key] = value;
    }
    return result;
}

interface MutableProgramOffer extends Omit<ProgramOffer, 'prices'> {
    prices: ProgramPrice[];
}

/** Цены и документы одной записи: запрос записи с документами и запрос вариантов с ценами. */
export class CatalogOffersQuery extends CatalogOffersQueryPort {
    constructor(private readonly pool: DatabasePool) {
        super();
    }

    async load(id: CatalogId): Promise<RawCatalogOffers | null> {
        return id.entity === 'program'
            ? this.loadProgram(id.sourceId)
            : this.loadCourse(id.sourceId);
    }

    private async loadProgram(sourceId: string): Promise<RawCatalogOffers | null> {
        const heads = await this.pool.any(sql.type(programHeadRow)`
            SELECT p.id::text AS id, ${PROGRAM_TITLE} AS title,
                   p.curriculum, p.product_presentation AS presentation,
                   q.curriculum AS q_curriculum, q.presentation AS q_presentation
            FROM programs p
            LEFT JOIN qualification_project q ON q.id = p.qualification_project_id
            WHERE p.source_id = ${sourceId}
        `);
        if (heads.length === 0) return null;
        const head = heads[0];
        const rows = await this.pool.any(sql.type(programPriceRow)`
            SELECT po.id::text AS offer_id, sf.name AS study_format, ab.name AS admission_base,
                   po.duration, po.notes, pr.period, pr.kind, pr.amount
            FROM program_offers po
            JOIN study_formats sf ON sf.id = po.study_format_id
            LEFT JOIN admission_bases ab ON ab.id = po.admission_base_id
            LEFT JOIN offer_prices pr ON pr.offer_id = po.id
            WHERE po.program_id = ${head.id}::uuid
            ORDER BY sf.id, ab.id NULLS LAST, po.id, pr.period, pr.kind
        `);
        const offers = new Map<
            string,
            { offer: MutableProgramOffer; amounts: Map<string, { first?: number; next?: number }> }
        >();
        for (const row of rows) {
            let entry = offers.get(row.offer_id);
            if (!entry) {
                entry = {
                    offer: {
                        kind: 'program',
                        studyFormat: row.study_format,
                        admissionBase: row.admission_base,
                        tariff: null,
                        duration: row.duration,
                        hours: null,
                        notes: row.notes,
                        prices: [],
                    },
                    amounts: new Map(),
                };
                offers.set(row.offer_id, entry);
            }
            if (row.kind === null || row.amount === null) continue;
            const amount = entry.amounts.get(row.kind) ?? {};
            if (row.period === 'first_year') amount.first = row.amount;
            else if (row.period === 'next_years') amount.next = row.amount;
            entry.amounts.set(row.kind, amount);
        }
        const result: ProgramOffer[] = [];
        for (const { offer, amounts } of offers.values()) {
            for (const [dbKind, kind] of [
                ['standard', 'standard'],
                ['job_guarantee', 'guarantee'],
            ] as const) {
                const amount = amounts.get(dbKind);
                if (amount) {
                    offer.prices.push({
                        kind,
                        firstYear: amount.first ?? null,
                        nextYears: amount.next ?? null,
                    });
                }
            }
            result.push(offer);
        }
        return {
            sourceId,
            kind: 'program',
            title: head.title,
            offers: result,
            documents: documents({
                curriculum: head.curriculum,
                productPresentation: head.presentation,
                qualificationCurriculum: head.q_curriculum,
                qualificationPresentation: head.q_presentation,
            }),
        };
    }

    private async loadCourse(sourceId: string): Promise<RawCatalogOffers | null> {
        const heads = await this.pool.any(sql.type(courseHeadRow)`
            SELECT c.id::text AS id, c.name AS title,
                   c.curriculum, c.product_presentation AS presentation
            FROM courses c
            WHERE c.source_id = ${sourceId}
        `);
        if (heads.length === 0) return null;
        const head = heads[0];
        const rows = await this.pool.any(sql.type(coursePriceRow)`
            SELECT co.id::text AS offer_id, co.tariff, sf.name AS study_format, co.duration,
                   co.hours, co.notes, cp.kind, cp.amount
            FROM course_offers co
            LEFT JOIN study_formats sf ON sf.id = co.study_format_id
            LEFT JOIN course_prices cp ON cp.course_offer_id = co.id
            WHERE co.course_id = ${head.id}::uuid
            ORDER BY co.tariff, sf.id NULLS LAST, co.id,
                     array_position(ARRAY['full', 'installment', 'lump_sum'], cp.kind)
        `);
        const offers = new Map<string, CourseOffer & { prices: CoursePrice[] }>();
        for (const row of rows) {
            let offer = offers.get(row.offer_id);
            if (!offer) {
                offer = {
                    kind: 'course',
                    studyFormat: row.study_format,
                    tariff: row.tariff === 'default' ? null : row.tariff,
                    hours: row.hours,
                    duration: row.duration,
                    notes: row.notes,
                    prices: [],
                };
                offers.set(row.offer_id, offer);
            }
            if (
                row.amount !== null &&
                (row.kind === 'full' || row.kind === 'installment' || row.kind === 'lump_sum')
            ) {
                offer.prices.push({ kind: row.kind, amount: row.amount });
            }
        }
        return {
            sourceId,
            kind: 'course',
            title: head.title,
            offers: [...offers.values()],
            documents: documents({
                curriculum: head.curriculum,
                productPresentation: head.presentation,
            }),
        };
    }
}
