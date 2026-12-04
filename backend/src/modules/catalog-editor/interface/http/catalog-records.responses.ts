import { ApiProperty } from '@nestjs/swagger';
import type { CatalogRecord } from '../../domain/catalog-record';
import type {
    CatalogRecordPage,
    CatalogRecordRow,
} from '../../domain/ports/catalog-editor-query.port';

export class CatalogRecordRowResponse {
    @ApiProperty({ example: 'ПРГ-0001' }) sourceId!: string;
    @ApiProperty() title!: string;
    @ApiProperty({
        type: String,
        nullable: true,
        description: 'Профиль программы или направление курса',
    })
    subtitle!: string | null;
    @ApiProperty({ type: String, nullable: true }) organisation!: string | null;
    @ApiProperty({ type: String, nullable: true, description: 'Код уровня или вида курса' })
    levelOrKind!: string | null;
    @ApiProperty() offersCount!: number;
    @ApiProperty({ type: Number, nullable: true, description: 'Рубли' }) minPrice!: number | null;
    @ApiProperty({ type: Number, nullable: true, description: 'Рубли' }) maxPrice!: number | null;
    @ApiProperty({ type: String, format: 'date-time', nullable: true }) updatedAt!: string | null;
    @ApiProperty({ type: String, nullable: true }) updatedBy!: string | null;
    @ApiProperty() version!: number;
}

export class CatalogRecordPageResponse {
    @ApiProperty({ type: [CatalogRecordRowResponse] }) items!: CatalogRecordRowResponse[];
    @ApiProperty() total!: number;
    @ApiProperty() page!: number;
    @ApiProperty() pageSize!: number;
}

export class CatalogPriceResponse {
    @ApiProperty() id!: string;
    @ApiProperty() kind!: string;
    @ApiProperty({ type: String, nullable: true }) period!: string | null;
    @ApiProperty({ description: 'Рубли' }) amount!: number;
}

export class CatalogOfferResponse {
    @ApiProperty() id!: string;
    @ApiProperty({ type: String, nullable: true }) studyFormat!: string | null;
    @ApiProperty({ type: String, nullable: true }) admissionBase!: string | null;
    @ApiProperty({ type: String, nullable: true }) tariff!: string | null;
    @ApiProperty({ type: String, nullable: true }) duration!: string | null;
    @ApiProperty({ type: Number, nullable: true }) hours!: number | null;
    @ApiProperty({ type: String, nullable: true }) notes!: string | null;
    @ApiProperty({ type: [CatalogPriceResponse] }) prices!: CatalogPriceResponse[];
}

export class CatalogExamResponse {
    @ApiProperty() id!: string;
    @ApiProperty({ type: String, nullable: true }) admissionBase!: string | null;
    @ApiProperty() kind!: string;
    @ApiProperty() text!: string;
}

export class CatalogRecordResponse {
    @ApiProperty({ example: 'ПРГ-0001' }) sourceId!: string;
    @ApiProperty({ enum: ['program', 'course'] }) kind!: string;
    @ApiProperty({ type: 'object', additionalProperties: true }) fields!: Record<string, unknown>;
    @ApiProperty({
        type: 'object',
        additionalProperties: { type: 'string', nullable: true },
        nullable: true,
        description: 'Разделы описания; null - описания ещё нет',
    })
    info!: Record<string, string | null> | null;
    @ApiProperty({ type: [CatalogOfferResponse] }) offers!: CatalogOfferResponse[];
    @ApiProperty({ type: [CatalogExamResponse] }) exams!: CatalogExamResponse[];
    @ApiProperty({ type: String, nullable: true }) qualificationProjectId!: string | null;
    @ApiProperty() version!: number;
    @ApiProperty({ type: String, format: 'date-time', nullable: true }) updatedAt!: string | null;
    @ApiProperty({ type: String, nullable: true }) updatedBy!: string | null;
}

function toRowResponse(row: CatalogRecordRow): CatalogRecordRowResponse {
    return {
        sourceId: row.sourceId,
        title: row.title,
        subtitle: row.subtitle,
        organisation: row.organisation,
        levelOrKind: row.levelOrKind,
        offersCount: row.offersCount,
        minPrice: row.minPrice,
        maxPrice: row.maxPrice,
        updatedAt: row.updatedAt?.toISOString() ?? null,
        updatedBy: row.updatedBy,
        version: row.version,
    };
}

export function toCatalogRecordPageResponse(page: CatalogRecordPage): CatalogRecordPageResponse {
    return {
        items: page.items.map(toRowResponse),
        total: page.total,
        page: page.page,
        pageSize: page.pageSize,
    };
}

/** Запись целиком; внутренний UUID записи (`ownerId`) наружу не отдаётся. */
export function toCatalogRecordResponse(record: CatalogRecord): CatalogRecordResponse {
    return {
        sourceId: record.sourceId,
        kind: record.ownerType,
        fields: { ...record.fields },
        info: record.info === null ? null : { ...record.info.sections },
        offers: record.offers.map((offer) => ({
            id: offer.id,
            studyFormat: offer.studyFormatCode,
            admissionBase: offer.admissionBaseCode,
            tariff: offer.tariff,
            duration: offer.duration,
            hours: offer.hours,
            notes: offer.notes,
            prices: offer.prices.map((price) => ({
                id: price.id,
                kind: price.kind,
                period: price.period,
                amount: price.amount.rubles,
            })),
        })),
        exams: record.exams.map((exam) => ({
            id: exam.id,
            admissionBase: exam.admissionBaseCode,
            kind: exam.kind,
            text: exam.text,
        })),
        qualificationProjectId: record.qualificationProjectId,
        version: record.version.value,
        updatedAt: record.mark.updatedAt?.toISOString() ?? null,
        updatedBy: record.mark.updatedByLogin ?? null,
    };
}
