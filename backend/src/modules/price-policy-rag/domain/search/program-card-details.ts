/** Сырые поля программы для карточки: как пришли из SQL, без очистки. */
export interface RawProgramCardDetails {
    readonly level: string | null;
    readonly governmentSupport: boolean | null;
    readonly direction: string | null;
    readonly directionCode: string | null;
    readonly specialization: string | null;
    readonly profile: string | null;
    readonly qualificationDiploma: string | null;
    readonly notes: string | null;
    /** Сроки подходящих вариантов. */
    readonly durations: readonly (string | null)[] | null;
    /** Названия баз поступления подходящих вариантов. */
    readonly admissionBases: readonly (string | null)[] | null;
    /** Примечания подходящих вариантов. */
    readonly offerNotes: readonly (string | null)[] | null;
}

/** Поля первичного подбора в карточке программы; пустое отсутствует. */
export interface ProgramCardDetails {
    readonly level?: string;
    readonly government_support?: true;
    readonly direction?: string;
    readonly direction_code?: string;
    readonly specialization?: string;
    readonly profile?: string;
    readonly qualification_diploma?: string;
    readonly notes?: string;
    readonly durations?: readonly string[];
    readonly admission_bases?: readonly string[];
    readonly offer_notes?: readonly string[];
}

export interface ProgramCardDetailsOptions {
    /** Предел длины notes и каждого элемента offer_notes, символов. */
    readonly notesMaxChars: number;
}

function clean(value: string | null | undefined): string | undefined {
    const trimmed = value?.trim();
    return trimmed === undefined || trimmed === '' ? undefined : trimmed;
}

function truncate(value: string, max: number): string {
    return value.length <= max ? value : `${value.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

function cleanList(values: readonly (string | null)[] | null, max?: number): string[] | undefined {
    const list = (values ?? [])
        .map(clean)
        .filter((item): item is string => item !== undefined)
        .map((item) => (max === undefined ? item : truncate(item, max)));
    return list.length === 0 ? undefined : list;
}

/** Очищает сырые поля: обрезает пробелы, выбрасывает пустое, усекает примечания. */
export function buildProgramCardDetails(
    raw: RawProgramCardDetails,
    options: ProgramCardDetailsOptions,
): ProgramCardDetails | undefined {
    const max = options.notesMaxChars;
    const notes = clean(raw.notes);
    const level = clean(raw.level);
    const direction = clean(raw.direction);
    const directionCode = clean(raw.directionCode);
    const specialization = clean(raw.specialization);
    const profile = clean(raw.profile);
    const qualification = clean(raw.qualificationDiploma);
    const durations = cleanList(raw.durations);
    const bases = cleanList(raw.admissionBases);
    const offerNotes = cleanList(raw.offerNotes, max);
    const details: ProgramCardDetails = {
        ...(level !== undefined && { level }),
        ...(raw.governmentSupport === true && { government_support: true }),
        ...(direction !== undefined && { direction }),
        ...(directionCode !== undefined && { direction_code: directionCode }),
        ...(specialization !== undefined && { specialization }),
        ...(profile !== undefined && { profile }),
        ...(qualification !== undefined && { qualification_diploma: qualification }),
        ...(notes !== undefined && { notes: truncate(notes, max) }),
        ...(durations !== undefined && { durations }),
        ...(bases !== undefined && { admission_bases: bases }),
        ...(offerNotes !== undefined && { offer_notes: offerNotes }),
    };
    return Object.keys(details).length === 0 ? undefined : details;
}
