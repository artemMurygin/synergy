import type {
    CatalogWarning,
    CourseInfoRow,
    CourseOfferRow,
    CoursePriceKind,
    CoursePriceRow,
    CourseRow,
    CourseTariff,
} from '../domain/catalog-plan';
import type { CatalogDictionaries } from '../domain/catalog-dictionaries';
import type { SourceRecord } from '../domain/catalog-source';
import { normalizeEmpty } from '../domain/normalization/empty-value';
import { mapCourseFormat, mapCourseKind } from '../domain/normalization/dictionary-values';
import { formatMaterialLinks } from '../domain/normalization/material-links';
import { buildNotes } from '../domain/normalization/notes';
import { parsePrice } from '../domain/normalization/price';
import type { CourseGroup } from './glue-short-courses';
import type { IdGenerator } from './id-generator';
import type { OrganisationRegistry } from './organisation-registry';

export interface CoursesPart {
    readonly courseInfos: readonly CourseInfoRow[];
    readonly courses: readonly CourseRow[];
    readonly courseOffers: readonly CourseOfferRow[];
    readonly coursePrices: readonly CoursePriceRow[];
    readonly warnings: readonly CatalogWarning[];
}

/** 20 текстовых колонок field-mapping.md «В courses.notes» (порядок строк — порядок колонок листа). */
const NOTES_TEXT_FIELDS: ReadonlySet<string> = new Set([
    'product.installment_max_term',
    'product.hours_theory',
    'product.hours_practice',
    'product.enrollment_date',
    'product.access_term',
    'product.lessons_count',
    'product.price_terms',
    'product.promo',
    'product.qualification',
    'product.employment',
    'product.internship',
    'product.tutor_meetings',
    'product.practice_location',
    'product.homework_count',
    'product.diploma_projects',
    'product.gift_courses',
    'product.schedule',
    'product.venue',
    'product.enrollment_status',
    'product.group_set',
]);
/** Ещё 2 колонки notes со ссылками (правило 9). */
const NOTES_LINK_FIELDS: ReadonlySet<string> = new Set([
    'product.material.site',
    'product.material.diploma_sample',
]);

const TARIFFS = ['basic', 'optima', 'premium'] as const;
const PRICE_NOTE_LABEL = 'цена';

function text(record: SourceRecord, fieldId: string): string | null {
    return normalizeEmpty(record.cells.get(fieldId)?.value);
}

function link(record: SourceRecord, fieldId: string): string | null {
    const cell = record.cells.get(fieldId);
    return cell ? formatMaterialLinks(cell, labelOf(record, fieldId)) : null;
}

function labelOf(record: SourceRecord, fieldId: string): string {
    const label = normalizeEmpty(record.labels.get(fieldId));
    return label ?? fieldId;
}

function distinct(values: readonly (string | null)[]): string[] {
    const result: string[] = [];
    for (const value of values) {
        if (value !== null && !result.includes(value)) result.push(value);
    }
    return result;
}

function joinOrNull(values: readonly (string | null)[], separator: string): string | null {
    const unique = distinct(values);
    return unique.length === 0 ? null : unique.join(separator);
}

function entryLine(label: string, value: string): string | null {
    return buildNotes([{ label, value }]);
}

function sourceIdsOf(records: readonly SourceRecord[]): string[] {
    return records.map((record) => record.sourceId);
}

interface FormChoice {
    readonly code: string | null;
    /** Исходный текст формы, который нужно сохранить в notes варианта. */
    readonly noteValue?: string;
}

interface VariantDraft {
    readonly tariff: CourseTariff;
    readonly formatCode: string | null;
    duration: string | null;
    hours: number | null;
    readonly noteLines: string[];
    readonly prices: Map<CoursePriceKind, number>;
    /** ID строк, задавших срок, часы и цены: по ним называем строки дубля. */
    durationSource: string | null;
    hoursSource: string | null;
    readonly priceSources: Map<CoursePriceKind, string>;
    /** Вариант отделён из-за расхождения: строки с расходящимися значениями. */
    readonly duplicateSourceIds: string[] | null;
}

/** Строки уже собранного варианта, чьи значения расходятся с новой строкой. */
function conflictingSources(
    existing: VariantDraft,
    duration: string | null,
    hours: number | null,
    amounts: readonly (readonly [CoursePriceKind, number])[],
): string[] {
    const sources: (string | null)[] = [];
    if (!agrees(existing.duration, duration)) sources.push(existing.durationSource);
    if (!agrees(existing.hours, hours)) sources.push(existing.hoursSource);
    for (const [kind, amount] of amounts) {
        const current = existing.prices.get(kind);
        if (current !== undefined && current !== amount) {
            sources.push(existing.priceSources.get(kind) ?? null);
        }
    }
    return sources.filter((id): id is string => id !== null);
}

interface HoursParse {
    readonly value: number | null;
    readonly unparsed: string | null;
}

/** Целое число часов как есть; нечисловой текст — в notes. Валидатор (D8) проверит «целое > 0». */
function parseHours(raw: string | null): HoursParse {
    if (raw === null) return { value: null, unparsed: null };
    const numeric = Number(raw.replace(/\s+/g, '').replace(',', '.'));
    if (/^[\d\s.,]+$/.test(raw) && Number.isFinite(numeric)) {
        return { value: numeric, unparsed: null };
    }
    return { value: null, unparsed: raw };
}

function agrees<T>(a: T | null, b: T | null): boolean {
    return a === null || b === null || a === b;
}

class GroupMapper {
    private readonly warnings: CatalogWarning[] = [];
    /** Совместимые строки с одним «тариф|форма» сливаются; расходящиеся остаются дублем для валидатора. */
    private readonly variants: VariantDraft[] = [];

    constructor(
        private readonly group: CourseGroup,
        private readonly dictionaries: CatalogDictionaries,
    ) {}

    collectedWarnings(): CatalogWarning[] {
        return this.warnings;
    }

    draftedVariants(): VariantDraft[] {
        return [...this.variants];
    }

    private get records(): readonly SourceRecord[] {
        return this.group.records;
    }

    scalar(fieldId: string): string | null {
        return joinOrNull(
            this.records.map((record) => text(record, fieldId)),
            '; ',
        );
    }

    links(fieldId: string): string | null {
        return joinOrNull(
            this.records.map((record) => link(record, fieldId)),
            '\n',
        );
    }

    section(fieldIds: readonly string[], linkFieldIds: readonly string[] = []): string | null {
        const parts: (string | null)[] = [];
        for (const record of this.records) {
            for (const fieldId of fieldIds) parts.push(text(record, fieldId));
            for (const fieldId of linkFieldIds) parts.push(link(record, fieldId));
        }
        return joinOrNull(parts, '\n\n');
    }

    kind(): { code: string | null; extraNote: string | null } {
        const filled = this.records
            .map((record) => ({ record, raw: text(record, 'product.kind') }))
            .filter((item): item is { record: SourceRecord; raw: string } => item.raw !== null);
        if (filled.length === 0) return { code: null, extraNote: null };
        const first = filled[0];

        const keyOf = (raw: string): string => {
            const match = mapCourseKind(raw, this.dictionaries.codes.courseKinds);
            return match !== null && 'code' in match ? match.code : raw;
        };
        const keys = distinct(filled.map((item) => keyOf(item.raw)));
        if (keys.length > 1) {
            this.warnings.push({
                kind: 'course_kind',
                value: `расхождение вида: ${distinct(filled.map((item) => item.raw)).join('; ')}`,
                sourceIds: sourceIdsOf(this.records),
            });
        }

        const match = mapCourseKind(first.raw, this.dictionaries.codes.courseKinds);
        if (match !== null && 'code' in match) return { code: match.code, extraNote: null };
        this.warnings.push({
            kind: 'course_kind',
            value: first.raw,
            sourceIds: filled
                .filter((item) => item.raw === first.raw)
                .map((item) => item.record.sourceId),
        });
        return {
            code: null,
            extraNote: entryLine(labelOf(first.record, 'product.kind'), first.raw),
        };
    }

    notes(extra: string | null): string | null {
        if (this.records.length === 0) return null;
        const first = this.records[0];
        const lines: string[] = [];
        for (const fieldId of first.cells.keys()) {
            const isText = NOTES_TEXT_FIELDS.has(fieldId);
            if (!isText && !NOTES_LINK_FIELDS.has(fieldId)) continue;
            const values = this.records.map((record) =>
                isText ? text(record, fieldId) : link(record, fieldId),
            );
            for (const value of distinct(values)) {
                const line = entryLine(labelOf(first, fieldId), value);
                if (line !== null && !lines.includes(line)) lines.push(line);
            }
        }
        if (extra !== null) lines.push(extra);
        return lines.length === 0 ? null : lines.join('\n');
    }

    /** Все варианты группы: формы склеенных строк дают свои default (D6). */
    buildVariants(): void {
        const groupCodes = distinct(
            this.records.flatMap((record) => {
                const raw = text(record, 'product.format');
                const match =
                    raw === null
                        ? null
                        : mapCourseFormat(raw, this.dictionaries.codes.studyFormats);
                return match !== null && 'codes' in match ? match.codes : [];
            }),
        );
        for (const record of this.records) {
            this.addRecordVariants(record, groupCodes);
        }
    }

    private formsOf(record: SourceRecord, groupCodes: readonly string[]): FormChoice[] {
        const raw = text(record, 'product.format');
        if (raw === null) {
            return groupCodes.length > 0 ? groupCodes.map((code) => ({ code })) : [{ code: null }];
        }
        const match = mapCourseFormat(raw, this.dictionaries.codes.studyFormats);
        if (match === null || 'unknown' in match) {
            this.warnings.push({ kind: 'format', value: raw, sourceIds: [record.sourceId] });
            return [{ code: null, noteValue: raw }];
        }
        return match.codes.map((code) =>
            match.note === undefined ? { code } : { code, noteValue: match.note },
        );
    }

    private addRecordVariants(record: SourceRecord, groupCodes: readonly string[]): void {
        const forms = this.formsOf(record, groupCodes);
        const duration = text(record, 'product.duration');
        const hoursRaw = text(record, 'product.hours');
        const formatRaw = text(record, 'product.format');

        const defaultPrices = this.priceSlots(record, [
            ['full', 'product.price'],
            ['installment', 'product.price_installment'],
            ['lump_sum', 'product.price_lump_sum'],
        ]);
        const tariffSlots = TARIFFS.map((tariff) => ({
            tariff,
            hoursRaw: text(record, `offer.${tariff}.hours`),
            prices: this.priceSlots(record, [['full', `offer.${tariff}.price_base`]]),
        })).filter((slot) => slot.hoursRaw !== null || slot.prices.filled);

        const createDefault =
            defaultPrices.filled ||
            (tariffSlots.length === 0 &&
                (duration !== null || hoursRaw !== null || formatRaw !== null));

        for (const form of forms) {
            const formLine =
                form.noteValue === undefined
                    ? null
                    : entryLine(labelOf(record, 'product.format'), form.noteValue);
            if (createDefault) {
                const tariffNote = text(record, 'product.tariff');
                this.addVariant('default', form.code, {
                    duration,
                    hoursRaw,
                    record,
                    prices: defaultPrices,
                    noteLines: [
                        formLine,
                        tariffNote === null
                            ? null
                            : entryLine(labelOf(record, 'product.tariff'), tariffNote),
                    ],
                });
            }
            for (const slot of tariffSlots) {
                this.addVariant(slot.tariff, form.code, {
                    duration,
                    hoursRaw: slot.hoursRaw,
                    record,
                    prices: slot.prices,
                    noteLines: [formLine],
                });
            }
        }
    }

    private priceSlots(
        record: SourceRecord,
        columns: readonly (readonly [CoursePriceKind, string])[],
    ): PriceSlots {
        const amounts: [CoursePriceKind, number][] = [];
        const noteLines: string[] = [];
        let filled = false;
        for (const [kind, fieldId] of columns) {
            const parsed = parsePrice(record.cells.get(fieldId)?.value ?? '');
            if (parsed === null) continue;
            filled = true;
            if (parsed.kind === 'amount') {
                amounts.push([kind, parsed.amount]);
                const line =
                    parsed.note === undefined ? null : entryLine(PRICE_NOTE_LABEL, parsed.note);
                if (line !== null) noteLines.push(line);
            } else {
                const line = entryLine(PRICE_NOTE_LABEL, parsed.raw);
                if (line !== null) noteLines.push(line);
                this.warnings.push({
                    kind: 'price',
                    value: parsed.raw,
                    sourceIds: [record.sourceId],
                });
            }
        }
        return { filled, amounts, noteLines };
    }

    private addVariant(
        tariff: CourseTariff,
        formatCode: string | null,
        data: {
            readonly duration: string | null;
            readonly hoursRaw: string | null;
            readonly record: SourceRecord;
            readonly prices: PriceSlots;
            readonly noteLines: readonly (string | null)[];
        },
    ): void {
        const hours = parseHours(data.hoursRaw);
        const sourceId = data.record.sourceId;
        const siblings = this.variants.filter(
            (existing) => existing.tariff === tariff && existing.formatCode === formatCode,
        );
        const compatible = siblings.find(
            (existing) =>
                agrees(existing.duration, data.duration) &&
                agrees(existing.hours, hours.value) &&
                data.prices.amounts.every(
                    ([kind, amount]) => (existing.prices.get(kind) ?? amount) === amount,
                ),
        );
        // Расхождение значений при одинаковых тарифе и форме не сливаем: отдельный вариант
        // даст дубль course_offers, и валидатор откажет в записи с ID строк, давших
        // расходящиеся значения (спека «Дубль варианта»).
        let draft: VariantDraft;
        if (compatible === undefined) {
            const conflicts =
                siblings.length === 0
                    ? null
                    : [
                          ...new Set([
                              ...siblings.flatMap((existing) =>
                                  conflictingSources(
                                      existing,
                                      data.duration,
                                      hours.value,
                                      data.prices.amounts,
                                  ),
                              ),
                              sourceId,
                          ]),
                      ];
            draft = {
                tariff,
                formatCode,
                duration: null,
                hours: null,
                noteLines: [],
                prices: new Map(),
                durationSource: null,
                hoursSource: null,
                priceSources: new Map(),
                duplicateSourceIds: conflicts,
            };
            this.variants.push(draft);
        } else {
            draft = compatible;
        }
        if (draft.duration === null && data.duration !== null) {
            draft.duration = data.duration;
            draft.durationSource = sourceId;
        }
        if (draft.hours === null && hours.value !== null) {
            draft.hours = hours.value;
            draft.hoursSource = sourceId;
        }
        const extraLines = [...data.noteLines, ...data.prices.noteLines];
        if (hours.unparsed !== null) {
            this.warnings.push({
                kind: 'other',
                value: `часы: ${hours.unparsed}`,
                sourceIds: [data.record.sourceId],
            });
            extraLines.push(entryLine(labelOf(data.record, 'product.hours'), hours.unparsed));
        }
        for (const line of extraLines) {
            if (line !== null && !draft.noteLines.includes(line)) draft.noteLines.push(line);
        }
        for (const [kind, amount] of data.prices.amounts) {
            if (!draft.prices.has(kind)) {
                draft.prices.set(kind, amount);
                draft.priceSources.set(kind, sourceId);
            }
        }
    }
}

interface PriceSlots {
    readonly filled: boolean;
    readonly amounts: readonly (readonly [CoursePriceKind, number])[];
    readonly noteLines: readonly string[];
}

/**
 * Курсы, course_info, варианты и цены по группам склейки (D6).
 * Организации берутся из общего реестра (программы и курсы — одна таблица organisation).
 */
export function mapCourses(
    groups: readonly CourseGroup[],
    organisations: OrganisationRegistry,
    ids: IdGenerator,
    dictionaries: CatalogDictionaries,
): CoursesPart {
    const courseInfos: CourseInfoRow[] = [];
    const courses: CourseRow[] = [];
    const courseOffers: CourseOfferRow[] = [];
    const coursePrices: CoursePriceRow[] = [];
    const warnings: CatalogWarning[] = [];

    for (const group of groups) {
        if (group.records.length === 0) continue;
        const first = group.records[0];
        const mapper = new GroupMapper(group, dictionaries);
        const kind = mapper.kind();

        const holder =
            group.records.map((record) => text(record, 'product.holder')).find((v) => v !== null) ??
            null;
        const infoDraft = {
            about: mapper.section(['product.description', 'content.about', 'content.accent']),
            advantages: mapper.section(['content.advantages'], ['product.material.utp']),
            studyProcess: mapper.section(['content.format_details']),
            disciplines: mapper.section(['content.disciplines']),
            audience: mapper.section(['content.audience']),
            practice: mapper.section(['content.practice']),
            teachers: mapper.section(['content.teachers']),
            goals: mapper.section(['content.result']),
            alumni: mapper.section(['content.successful_students']),
            admissionDocuments: mapper.section(['content.admission_documents']),
            faq: mapper.section(['content.faq']),
        };
        let courseInfoId: string | null = null;
        if (Object.values(infoDraft).some((value) => value !== null)) {
            courseInfoId = ids();
            courseInfos.push({ id: courseInfoId, ...infoDraft });
        }

        const courseId = ids();
        courses.push({
            id: courseId,
            sourceIds: sourceIdsOf(group.records),
            organisationId: holder === null ? null : organisations.idOf(holder),
            kindCode: kind.code,
            name: text(first, 'product.name') ?? '',
            direction: mapper.scalar('product.direction'),
            document: mapper.scalar('product.document'),
            curriculum: mapper.links('product.material.curriculum'),
            productPresentation: mapper.links('product.material'),
            courseInfoId,
            notes: mapper.notes(kind.extraNote),
        });

        mapper.buildVariants();
        for (const draft of mapper.draftedVariants()) {
            const offerId = ids();
            courseOffers.push({
                id: offerId,
                courseId,
                tariff: draft.tariff,
                studyFormatCode: draft.formatCode,
                duration: draft.duration,
                hours: draft.hours,
                notes: draft.noteLines.length === 0 ? null : draft.noteLines.join('\n'),
                ...(draft.duplicateSourceIds === null
                    ? {}
                    : { duplicateSourceIds: draft.duplicateSourceIds }),
            });
            for (const [priceKind, amount] of draft.prices) {
                coursePrices.push({ id: ids(), courseOfferId: offerId, kind: priceKind, amount });
            }
        }
        warnings.push(...mapper.collectedWarnings());
    }

    return { courseInfos, courses, courseOffers, coursePrices, warnings };
}
