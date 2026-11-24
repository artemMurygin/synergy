import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';

/** Фикстуры БД для тестов поиска по каталогу: SQL-вставки в таблицы каталога (словари заполнены миграцией 048). */

export const MODEL = 'openai/text-embedding-3-small';
export const DIM = 1536;

/** Единичный вектор: позиция задаёт «направление», косинусное расстояние между разными позициями = 1. */
export function basis(position: number, weight = 1): number[] {
    const values = new Array<number>(DIM).fill(0);
    values[position] = weight;
    if (weight !== 1) values[position + 1] = 1;
    return values;
}

export const vectorLiteral = (vector: readonly number[]): string => `[${vector.join(',')}]`;

export interface ProgramFixture {
    readonly sourceId?: string | null;
    readonly direction?: string | null;
    readonly profile?: string | null;
    readonly level?: string | null;
    readonly organisation?: string | null;
    readonly governmentSupport?: boolean;
    readonly directionCode?: string | null;
    readonly specialization?: string | null;
    readonly qualificationDiploma?: string | null;
    readonly notes?: string | null;
}

export interface ProgramOfferFixture {
    /** Код формы (study_formats.code). */
    readonly format: string;
    /** Код базы (grade9/grade11/spo/vo) или null. */
    readonly base?: string | null;
    readonly duration?: string | null;
    readonly notes?: string | null;
    readonly firstYear?: number | null;
    readonly firstYearGuarantee?: number | null;
    readonly nextYears?: number | null;
}

export interface CourseFixture {
    readonly sourceId?: string | null;
    readonly name?: string;
    readonly kind?: string | null;
    readonly organisation?: string | null;
}

export interface CourseOfferFixture {
    /** Код формы или null (форма не указана). */
    readonly format: string | null;
    readonly tariff?: 'default' | 'basic' | 'optima' | 'premium';
    readonly hours?: number | null;
    readonly full?: number | null;
    readonly installment?: number | null;
    readonly lumpSum?: number | null;
}

export class CatalogSearchFixtures {
    constructor(private readonly client: Client) {}

    async truncate(): Promise<void> {
        await this.client.query(
            `TRUNCATE search_documents, offer_prices, program_offers, programs, course_prices,
                      course_offers, courses, organisation CASCADE`,
        );
    }

    private async organisationId(name: string | null | undefined): Promise<string | null> {
        if (name === null || name === undefined) return null;
        const { rows } = await this.client.query<{ id: string }>(
            `INSERT INTO organisation (name) VALUES ($1)
             ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
            [name],
        );
        return rows[0].id;
    }

    async courseKind(code: string, name: string = code): Promise<void> {
        await this.client.query(
            `INSERT INTO course_kinds (code, name) VALUES ($1, $2) ON CONFLICT (code) DO NOTHING`,
            [code, name],
        );
    }

    async program(fixture: ProgramFixture = {}): Promise<string> {
        const id = randomUUID();
        const orgId = await this.organisationId(fixture.organisation);
        await this.client.query(
            `INSERT INTO programs (id, source_id, organization_id, program_level_id, has_government_support,
                                   direction, profile, direction_code, specialization,
                                   qualification_diploma, notes)
             VALUES ($1, $2, $3, (SELECT id FROM program_levels WHERE code = $4), $5, $6, $7, $8,
                     $9, $10, $11)`,
            [
                id,
                fixture.sourceId === undefined ? `ПРГ-${id.slice(0, 8)}` : fixture.sourceId,
                orgId,
                fixture.level === undefined ? 'БАК' : fixture.level,
                fixture.governmentSupport ?? false,
                fixture.direction ?? 'Дизайн',
                fixture.profile ?? null,
                fixture.directionCode ?? null,
                fixture.specialization ?? null,
                fixture.qualificationDiploma ?? null,
                fixture.notes ?? null,
            ],
        );
        return id;
    }

    async programOffer(programId: string, fixture: ProgramOfferFixture): Promise<string> {
        const id = randomUUID();
        await this.client.query(
            `INSERT INTO program_offers (id, program_id, study_format_id, admission_base_id, duration, notes)
             VALUES ($1, $2, (SELECT id FROM study_formats WHERE code = $3),
                     (SELECT id FROM admission_bases WHERE code = $4), $5, $6)`,
            [
                id,
                programId,
                fixture.format,
                fixture.base ?? null,
                fixture.duration ?? null,
                fixture.notes ?? null,
            ],
        );
        const prices: [string, string, number | null | undefined][] = [
            ['first_year', 'standard', fixture.firstYear],
            ['first_year', 'job_guarantee', fixture.firstYearGuarantee],
            ['next_years', 'standard', fixture.nextYears],
        ];
        for (const [period, kind, amount] of prices) {
            if (amount === null || amount === undefined) continue;
            await this.client.query(
                `INSERT INTO offer_prices (offer_id, period, kind, amount) VALUES ($1, $2, $3, $4)`,
                [id, period, kind, amount],
            );
        }
        return id;
    }

    async course(fixture: CourseFixture = {}): Promise<string> {
        const id = randomUUID();
        const orgId = await this.organisationId(fixture.organisation);
        await this.client.query(
            `INSERT INTO courses (id, source_id, organization_id, course_kind_id, name)
             VALUES ($1, $2, $3, (SELECT id FROM course_kinds WHERE code = $4), $5)`,
            [
                id,
                fixture.sourceId === undefined ? `КРС-${id.slice(0, 8)}` : fixture.sourceId,
                orgId,
                fixture.kind === undefined ? null : fixture.kind,
                fixture.name ?? 'Курс',
            ],
        );
        return id;
    }

    async courseOffer(courseId: string, fixture: CourseOfferFixture): Promise<string> {
        const id = randomUUID();
        await this.client.query(
            `INSERT INTO course_offers (id, course_id, tariff, study_format_id, hours)
             VALUES ($1, $2, $3, (SELECT id FROM study_formats WHERE code = $4), $5)`,
            [id, courseId, fixture.tariff ?? 'default', fixture.format, fixture.hours ?? null],
        );
        const prices: [string, number | null | undefined][] = [
            ['full', fixture.full],
            ['installment', fixture.installment],
            ['lump_sum', fixture.lumpSum],
        ];
        for (const [kind, amount] of prices) {
            if (amount === null || amount === undefined) continue;
            await this.client.query(
                `INSERT INTO course_prices (course_offer_id, kind, amount) VALUES ($1, $2, $3)`,
                [id, kind, amount],
            );
        }
        return id;
    }

    async document(
        ownerType: 'program' | 'course',
        ownerId: string,
        summary: string,
        embedding: readonly number[] | null = null,
        model: string | null = embedding === null ? null : MODEL,
    ): Promise<void> {
        await this.client.query(
            `INSERT INTO search_documents (owner_type, owner_id, summary, content_hash, embedding, embedding_model)
             VALUES ($1, $2, $3, 'hash', $4, $5)`,
            [
                ownerType,
                ownerId,
                summary,
                embedding === null ? null : vectorLiteral(embedding),
                model,
            ],
        );
    }
}
