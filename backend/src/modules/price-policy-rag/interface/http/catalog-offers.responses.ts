import { ApiProperty } from '@nestjs/swagger';
import type { CatalogDocument } from '../../domain/offers/catalog-document';
import type {
    CatalogOffer,
    CatalogOffers,
    CoursePrice,
    PriceRange,
    ProgramPrice,
} from '../../domain/offers/catalog-offers';

export class PriceRangeResponse {
    @ApiProperty({ example: 180000 })
    readonly min!: number;

    @ApiProperty({ example: 460000 })
    readonly max!: number;

    @ApiProperty({ enum: ['first_year', 'course'] })
    readonly period!: string;
}

export class OfferPriceResponse {
    @ApiProperty({
        enum: ['standard', 'guarantee', 'full', 'installment', 'lump_sum'],
        description: 'Программа: standard | guarantee; курс: full | installment | lump_sum',
    })
    readonly kind!: string;

    @ApiProperty({ type: Number, nullable: true, required: false, description: 'Только программа' })
    readonly firstYear?: number | null;

    @ApiProperty({ type: Number, nullable: true, required: false, description: 'Только программа' })
    readonly nextYears?: number | null;

    @ApiProperty({ type: Number, nullable: true, required: false, description: 'Только курс' })
    readonly amount?: number | null;
}

export class OfferResponse {
    @ApiProperty({
        type: String,
        nullable: true,
        example: 'ПКО — программа классического обучения',
    })
    readonly studyFormat!: string | null;

    @ApiProperty({ type: String, nullable: true, required: false, description: 'Только программа' })
    readonly admissionBase?: string | null;

    @ApiProperty({ type: String, nullable: true, required: false, description: 'Только курс' })
    readonly tariff?: string | null;

    @ApiProperty({ type: String, nullable: true, example: '4 г' })
    readonly duration!: string | null;

    @ApiProperty({ type: Number, nullable: true, required: false, description: 'Только курс' })
    readonly hours?: number | null;

    @ApiProperty({ type: String, nullable: true })
    readonly notes!: string | null;

    @ApiProperty({ type: [OfferPriceResponse] })
    readonly prices!: OfferPriceResponse[];
}

export class CatalogDocumentResponse {
    @ApiProperty({
        enum: [
            'curriculum',
            'product_presentation',
            'qualification_curriculum',
            'qualification_presentation',
        ],
    })
    readonly kind!: string;

    @ApiProperty({ example: 'Учебный план' })
    readonly title!: string;

    @ApiProperty({ type: String, nullable: true })
    readonly note!: string | null;

    @ApiProperty({ type: String, nullable: true, description: 'Только http/https' })
    readonly url!: string | null;
}

export class CatalogOffersResponse {
    @ApiProperty({ example: 'ПРГ-0160' })
    readonly sourceId!: string;

    @ApiProperty({ enum: ['program', 'course'] })
    readonly kind!: string;

    @ApiProperty()
    readonly title!: string;

    @ApiProperty({ type: PriceRangeResponse, nullable: true })
    readonly priceRange!: PriceRangeResponse | null;

    @ApiProperty({ type: [OfferResponse] })
    readonly offers!: OfferResponse[];

    @ApiProperty({ type: [CatalogDocumentResponse] })
    readonly documents!: CatalogDocumentResponse[];

    constructor(source: CatalogOffers) {
        this.sourceId = source.sourceId;
        this.kind = source.kind;
        this.title = source.title;
        this.priceRange = source.priceRange === null ? null : toRange(source.priceRange);
        this.offers = source.offers.map(toOffer);
        this.documents = source.documents.map(toDocument);
    }
}

const toRange = ({ min, max, period }: PriceRange): PriceRangeResponse => ({ min, max, period });

const toProgramPrice = ({ kind, firstYear, nextYears }: ProgramPrice): OfferPriceResponse => ({
    kind,
    firstYear,
    nextYears,
});

const toCoursePrice = ({ kind, amount }: CoursePrice): OfferPriceResponse => ({ kind, amount });

function toOffer(offer: CatalogOffer): OfferResponse {
    if (offer.kind === 'program') {
        return {
            studyFormat: offer.studyFormat,
            admissionBase: offer.admissionBase,
            tariff: offer.tariff,
            duration: offer.duration,
            hours: offer.hours,
            notes: offer.notes,
            prices: offer.prices.map(toProgramPrice),
        };
    }
    return {
        studyFormat: offer.studyFormat,
        tariff: offer.tariff,
        hours: offer.hours,
        duration: offer.duration,
        notes: offer.notes,
        prices: offer.prices.map(toCoursePrice),
    };
}

const toDocument = ({ kind, title, note, url }: CatalogDocument): CatalogDocumentResponse => ({
    kind,
    title,
    note,
    url,
});
