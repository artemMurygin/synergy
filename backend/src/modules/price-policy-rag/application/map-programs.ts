import type { CatalogDictionaries } from '../domain/catalog-dictionaries';
import type {
    CatalogWarning,
    OfferPriceRow,
    PriceKind,
    PricePeriod,
    ProgramExamRow,
    ProgramInfoRow,
    ProgramOfferRow,
    ProgramRow,
    QualificationProjectRow,
} from '../domain/catalog-plan';
import type { SourceCell, SourceRecord } from '../domain/catalog-source';
import { normalizeDirectionCode } from '../domain/normalization/direction-code';
import { mapProgramLevel, parseStateSupport } from '../domain/normalization/dictionary-values';
import { normalizeEmpty } from '../domain/normalization/empty-value';
import { formatMaterialLinks } from '../domain/normalization/material-links';
import { buildNotes, type NoteEntry } from '../domain/normalization/notes';
import { parsePrice } from '../domain/normalization/price';
import type { IdGenerator } from './id-generator';
import { mapProgramExams } from './map-program-exams';
import { linkQualificationProject } from './map-qualification-projects';
import { type OrganisationRegistry } from './organisation-registry';

export interface ProgramsPart {
    readonly organisations: OrganisationRegistry;
    readonly programInfos: ProgramInfoRow[];
    readonly programs: ProgramRow[];
    readonly programOffers: ProgramOfferRow[];
    readonly offerPrices: OfferPriceRow[];
    readonly programExams: ProgramExamRow[];
    readonly warnings: CatalogWarning[];
}

/** Колонки программы, уходящие в notes (в порядке листа). */
const PROGRAM_NOTE_FIELDS = [
    'program.prof_spo',
    'program.addon.po',
    'program.accreditation_note',
    'program.admission_note',
    'program.addon.dpo',
    'program.format_note',
    'program.material.presentation',
] as const;

type InfoKey = Exclude<keyof ProgramInfoRow, 'id'>;

const PROGRAM_INFO_FIELDS: readonly (readonly [InfoKey, string])[] = [
    ['about', 'content.about'],
    ['teachers', 'content.teachers'],
    ['disciplines', 'content.disciplines'],
    ['practice', 'content.practice'],
    ['careers', 'content.careers'],
    ['alumni', 'content.alumni'],
    ['studyProcess', 'content.study_process'],
    ['graduation', 'content.graduation'],
    ['teachingCareer', 'content.teaching_career'],
    ['advantages', 'content.advantages'],
    ['extra', 'content.extra'],
    ['facilities', 'content.facilities'],
    ['freshmanKit', 'content.freshman_kit'],
    ['academicDegree', 'program.academic_degree'],
    ['goals', 'content.goals'],
];

const PRICE_FIELDS: Readonly<Record<string, { period: PricePeriod; kind: PriceKind }>> = {
    price_first_year: { period: 'first_year', kind: 'standard' },
    price_next_years: { period: 'next_years', kind: 'standard' },
    price_first_year_job_guarantee: { period: 'first_year', kind: 'job_guarantee' },
    price_next_years_job_guarantee: { period: 'next_years', kind: 'job_guarantee' },
};

const SURCHARGE_FORM = 'distance';

interface OfferDraft {
    readonly form: string;
    readonly base: string | null;
    flag: boolean;
    hasData: boolean;
    duration: string | null;
    readonly prices: { period: PricePeriod; kind: PriceKind; amount: number }[];
    readonly notes: NoteEntry[];
}

interface ParsedOfferColumn {
    readonly form: string;
    readonly base: string | null;
    readonly field: string;
}

/** `offer.<форма>.<база>.<поле>` или `offer.<форма>.<поле>`. */
function parseOfferColumn(fieldId: string): ParsedOfferColumn | null {
    const parts = fieldId.split('.');
    if (parts[0] !== 'offer') return null;
    if (parts.length === 4) return { form: parts[1], base: parts[2], field: parts[3] };
    if (parts.length === 3) return { form: parts[1], base: null, field: parts[2] };
    return null;
}

function text(record: SourceRecord, fieldId: string): string | null {
    return normalizeEmpty(record.cells.get(fieldId)?.value);
}

function material(record: SourceRecord, fieldId: string): string | null {
    const cell: SourceCell | undefined = record.cells.get(fieldId);
    return cell ? formatMaterialLinks(cell, record.labels.get(fieldId) ?? '') : null;
}

function labelOf(record: SourceRecord, fieldId: string, fallback: string): string {
    return normalizeEmpty(record.labels.get(fieldId)) ?? fallback;
}

function buildOfferDrafts(
    record: SourceRecord,
    warnings: CatalogWarning[],
): { drafts: OfferDraft[]; surcharge: NoteEntry | null } {
    const drafts = new Map<string, OfferDraft>();
    let surcharge: NoteEntry | null = null;

    for (const [fieldId, cell] of record.cells) {
        const column = parseOfferColumn(fieldId);
        if (!column) continue;
        const value = normalizeEmpty(cell.value);

        if (column.base === null && column.field === 'job_guarantee_surcharge') {
            if (value !== null) {
                surcharge = {
                    label: labelOf(record, fieldId, 'доплата за гарантию'),
                    value,
                };
            }
            continue;
        }

        const key = `${column.form}|${column.base ?? ''}`;
        let draft = drafts.get(key);
        if (!draft) {
            draft = {
                form: column.form,
                base: column.base,
                flag: false,
                hasData: false,
                duration: null,
                prices: [],
                notes: [],
            };
            drafts.set(key, draft);
        }
        if (value === null) continue;

        if (column.field === 'available') {
            // Флаг формы без базы вариант не создаёт.
            if (column.base !== null) draft.flag = true;
        } else if (column.field === 'duration') {
            draft.duration = value;
            draft.hasData = true;
        } else if (column.field === 'duration_with_po') {
            draft.notes.push({ label: labelOf(record, fieldId, 'Срок с ПО'), value });
        } else if (column.field === 'note') {
            draft.notes.push({ label: labelOf(record, fieldId, 'примечание'), value });
            draft.hasData = true;
        } else if (column.field === 'price') {
            // Не одна цена (например, по семестрам): текст уходит в notes.
            draft.notes.push({ label: 'цена', value });
            draft.hasData = true;
            warnings.push({ kind: 'price', value, sourceIds: [record.sourceId] });
        } else if (column.field in PRICE_FIELDS) {
            const target = PRICE_FIELDS[column.field];
            const parsed = parsePrice(value);
            if (parsed === null) continue;
            draft.hasData = true;
            if (parsed.kind === 'amount') {
                draft.prices.push({ ...target, amount: parsed.amount });
                if (parsed.note !== undefined) {
                    draft.notes.push({ label: 'цена', value: parsed.note });
                }
            } else {
                draft.notes.push({ label: 'цена', value: parsed.raw });
                warnings.push({ kind: 'price', value: parsed.raw, sourceIds: [record.sourceId] });
            }
        }
    }
    return { drafts: [...drafts.values()], surcharge };
}

export function mapPrograms(
    records: readonly SourceRecord[],
    qualificationProjects: readonly QualificationProjectRow[],
    ids: IdGenerator,
    organisations: OrganisationRegistry,
    dictionaries: CatalogDictionaries,
): ProgramsPart {
    const programInfos: ProgramInfoRow[] = [];
    const programs: ProgramRow[] = [];
    const programOffers: ProgramOfferRow[] = [];
    const offerPrices: OfferPriceRow[] = [];
    const programExams: ProgramExamRow[] = [];
    const warnings: CatalogWarning[] = [];
    const infoIdByKey = new Map<string, string>();

    for (const record of records) {
        const sourceId = record.sourceId;
        const noteEntries: NoteEntry[] = [];

        const orgName = text(record, 'org.name');
        const organisationId = orgName === null ? null : organisations.idOf(orgName);
        const orgAbout = text(record, 'content.org_about');
        if (orgName !== null && orgAbout !== null) organisations.setNotes(orgName, orgAbout);

        const levelRaw = text(record, 'program.level');
        const level =
            levelRaw === null ? null : mapProgramLevel(levelRaw, dictionaries.codes.programLevels);
        let levelCode: string | null = null;
        if (level !== null) {
            if ('code' in level) {
                levelCode = level.code;
            } else {
                warnings.push({ kind: 'level', value: level.unknown, sourceIds: [sourceId] });
                noteEntries.push({
                    label: labelOf(record, 'program.level', 'уровень'),
                    value: level.unknown,
                });
            }
        }

        const directionCode = normalizeDirectionCode(
            record.cells.get('program.direction_code')?.value ?? '',
        );
        if (directionCode.warning !== undefined && directionCode.code !== null) {
            warnings.push({
                kind: directionCode.warning,
                value: directionCode.code,
                sourceIds: [sourceId],
            });
        }

        const specialization = text(record, 'program.specialty');
        const direction = text(record, 'program.direction');
        if (specialization === null && direction === null) {
            warnings.push({ kind: 'untitled_program', value: sourceId, sourceIds: [sourceId] });
        }

        for (const fieldId of PROGRAM_NOTE_FIELDS) {
            const cell = record.cells.get(fieldId);
            if (!cell) continue;
            // Правило 9: «Презентация клиенту» состоит из гиперссылок, URL нельзя терять.
            const value =
                fieldId === 'program.material.presentation'
                    ? (material(record, fieldId) ?? '')
                    : cell.value;
            noteEntries.push({ label: labelOf(record, fieldId, fieldId), value });
        }

        const faculty = text(record, 'program.faculty');
        const link = linkQualificationProject(
            { projectName: text(record, 'program.addon.qualification_project'), faculty },
            qualificationProjects,
        );
        if (link.projectId === null && link.reason !== undefined) {
            warnings.push({
                kind: 'qualification_link',
                value: link.reason,
                sourceIds: [sourceId],
            });
        }

        const sections = PROGRAM_INFO_FIELDS.map(([, fieldId]) => text(record, fieldId));
        let programInfoId: string | null = null;
        if (sections.some((section) => section !== null)) {
            const key = JSON.stringify(sections);
            programInfoId = infoIdByKey.get(key) ?? null;
            if (programInfoId === null) {
                programInfoId = ids();
                infoIdByKey.set(key, programInfoId);
                const sectionByKey = new Map(
                    PROGRAM_INFO_FIELDS.map(([name], index) => [name, sections[index]]),
                );
                programInfos.push({
                    id: programInfoId,
                    about: sectionByKey.get('about') ?? null,
                    teachers: sectionByKey.get('teachers') ?? null,
                    disciplines: sectionByKey.get('disciplines') ?? null,
                    practice: sectionByKey.get('practice') ?? null,
                    careers: sectionByKey.get('careers') ?? null,
                    alumni: sectionByKey.get('alumni') ?? null,
                    studyProcess: sectionByKey.get('studyProcess') ?? null,
                    graduation: sectionByKey.get('graduation') ?? null,
                    teachingCareer: sectionByKey.get('teachingCareer') ?? null,
                    advantages: sectionByKey.get('advantages') ?? null,
                    extra: sectionByKey.get('extra') ?? null,
                    facilities: sectionByKey.get('facilities') ?? null,
                    freshmanKit: sectionByKey.get('freshmanKit') ?? null,
                    academicDegree: sectionByKey.get('academicDegree') ?? null,
                    goals: sectionByKey.get('goals') ?? null,
                });
            }
        }

        const programId = ids();
        programs.push({
            id: programId,
            sourceId,
            organisationId,
            levelCode,
            hasGovernmentSupport: parseStateSupport(
                record.cells.get('program.state_support')?.value ?? '',
            ),
            specialization,
            direction,
            profile: text(record, 'program.profile'),
            faculty,
            directionCode: directionCode.code,
            qualificationDiploma: text(record, 'program.qualification'),
            qualificationProjectId: link.projectId,
            productPresentation: material(record, 'program.material.pp'),
            curriculum: material(record, 'program.material.up'),
            programInfoId,
            notes: buildNotes(noteEntries),
        });

        programExams.push(...mapProgramExams(record, programId, ids));

        const { drafts, surcharge } = buildOfferDrafts(record, warnings);
        for (const draft of drafts) {
            if (!draft.flag && !draft.hasData) continue;
            const offerId = ids();
            const entries =
                surcharge !== null && draft.form === SURCHARGE_FORM
                    ? [...draft.notes, surcharge]
                    : draft.notes;
            programOffers.push({
                id: offerId,
                programId,
                studyFormatCode: draft.form,
                admissionBaseCode: draft.base,
                duration: draft.duration,
                notes: buildNotes(entries),
            });
            for (const price of draft.prices) {
                offerPrices.push({ id: ids(), offerId, ...price });
            }
        }
    }

    return {
        organisations,
        programInfos,
        programs,
        programOffers,
        offerPrices,
        programExams,
        warnings,
    };
}
