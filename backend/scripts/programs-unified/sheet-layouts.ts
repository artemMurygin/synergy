/** Inclusive range of rows (1-based). */
export type RowRange = readonly [number, number];

/** Cells of one column that the agent must never see (credentials, invitations, personal contacts). */
export interface HiddenCells {
    readonly column: string;
    readonly rows: readonly RowRange[];
}

export interface SheetLayout {
    /** Rows (1-based) that form the column header; the label of a column joins them. */
    readonly headerRows: readonly number[];
    /** First row with data or section headers. */
    readonly firstDataRow: number;
    /** Columns the agent must never see (e.g. credentials). */
    readonly hiddenColumns?: readonly string[];
    /** Single cells or blocks inside otherwise needed columns that the agent must never see. */
    readonly hiddenCells?: readonly HiddenCells[];
}

export const SHEET_LAYOUTS: Readonly<Partial<Record<string, SheetLayout>>> = {
    СПО: { headerRows: [4, 5], firstDataRow: 6 },
    'МБ СПО': { headerRows: [1], firstDataRow: 2 },
    'МБ квалификация': { headerRows: [1], firstDataRow: 2, hiddenColumns: ['I'] },
    БАКСПЦ: { headerRows: [4, 5, 6], firstDataRow: 7 },
    МАГ: { headerRows: [4, 5], firstDataRow: 6 },
    МВА: { headerRows: [3], firstDataRow: 4 },
    'МБ МАГ': { headerRows: [2], firstDataRow: 3 },
    'МБ АСП': { headerRows: [2], firstDataRow: 3 },
    'МБ МТИ': { headerRows: [2], firstDataRow: 3 },
    'МБ МАП': { headerRows: [1], firstDataRow: 2 },
    'МБ ЮФУБГИСПИГ': { headerRows: [1], firstDataRow: 2 },
    'МБ МВА': { headerRows: [1], firstDataRow: 2 },
    // K and O hold demo LMS logins and passwords (rows 36, 44, 46) next to knowledge-base links.
    'МБ БАК': { headerRows: [1], firstDataRow: 2, hiddenColumns: ['K', 'O'] },
};

/**
 * Relations the name matcher cannot find. Key and value are `<sheet>!<row>`;
 * an empty value means the row has no counterpart.
 */
export const RELATION_OVERRIDES: Readonly<Record<string, string>> = {
    'СПО!52': 'МБ СПО!36',
    'СПО!62': 'МБ СПО!45',
    'СПО!70': 'МБ СПО!41',
    'СПО!80': '',
};

/** Columns that hold the program name, to check that a link leads to the same program. */
export interface LinkTitleColumns {
    /** Columns of the price row (e.g. direction and profile). */
    readonly source: readonly string[];
    /** Columns of the target row. */
    readonly target: readonly string[];
}

export interface LinkRelationRule {
    /** Price sheet and the column whose hyperlink points to the related row. */
    readonly sheet: string;
    readonly column: string;
    /** Name of the relation reported by find_related. */
    readonly relation: string;
    /**
     * Sheet the link must lead to. Also used when the link names no sheet (Google exports some
     * links as `null!4:4`).
     */
    readonly targetSheet?: string;
    /**
     * Rows of the price sheet the rule applies to. Sheets with several blocks (college, bachelor,
     * master) use the same column for different things, so a rule is limited to its block.
     */
    readonly rows?: readonly RowRange[];
    /**
     * When set, a link whose target row has a different program name than the price row is still
     * reported, but with a note to verify it.
     */
    readonly title?: LinkTitleColumns;
}

/** Below this similarity of the program names a link is reported with a verification note. */
export const LINK_TITLE_MIN_SIMILARITY = 0.7;

/**
 * Hyperlinks of the price sheets that point to the related rows; the hyperlinks of the
 * workbook are the primary source of relations, name matching is only a fallback.
 * The titles of СПО and БАКСПЦ are not checked: their names differ from the methodical base
 * by design (a specialty includes several professions).
 */
export const LINK_RELATIONS: readonly LinkRelationRule[] = [
    { sheet: 'СПО', column: 'V', relation: 'methodical_base', targetSheet: 'МБ СПО' },
    {
        sheet: 'СПО',
        column: 'F',
        relation: 'qualification_project',
        targetSheet: 'МБ квалификация',
    },
    { sheet: 'БАКСПЦ', column: 'Z', relation: 'methodical_base', targetSheet: 'МБ БАК' },
    {
        sheet: 'БАКСПЦ',
        column: 'G',
        relation: 'qualification_project',
        targetSheet: 'МБ квалификация',
    },
    { sheet: 'БАКСПЦ', column: 'H', relation: 'profession', targetSheet: 'МБ ПО' },
    // Master: direction (D) and profile (E) against «Направление / Профиль» (C) of the base.
    {
        sheet: 'МАГ',
        column: 'R',
        relation: 'methodical_base',
        targetSheet: 'МБ МАГ',
        title: { source: ['D', 'E'], target: ['C'] },
    },
    {
        sheet: 'МАГ',
        column: 'G',
        relation: 'qualification_project',
        targetSheet: 'МБ квалификация',
    },
    // Postgraduate (rows 6-43) and residency (rows 48-49); H and I lead to the same row.
    ...['H', 'I'].map((column): LinkRelationRule => ({
        sheet: 'АСПОРД',
        column,
        relation: 'methodical_base',
        targetSheet: 'МБ АСП',
        rows: [
            [6, 43],
            [48, 49],
        ],
        title: { source: ['C'], target: ['C'] },
    })),
    {
        sheet: 'АСПОРД',
        column: 'E',
        relation: 'qualification_project',
        targetSheet: 'МБ квалификация',
        rows: [
            [6, 43],
            [48, 49],
        ],
    },
    // MTI: college (5-18), bachelor (26-112) and master (117-128) use different columns.
    {
        sheet: 'МТИ',
        column: 'M',
        relation: 'methodical_base',
        targetSheet: 'МБ МТИ',
        rows: [[5, 18]],
        title: { source: ['C'], target: ['C'] },
    },
    {
        sheet: 'МТИ',
        column: 'N',
        relation: 'methodical_base',
        targetSheet: 'МБ МТИ',
        rows: [[26, 112]],
        title: { source: ['C', 'D'], target: ['B', 'C'] },
    },
    {
        sheet: 'МТИ',
        column: 'H',
        relation: 'methodical_base',
        targetSheet: 'МБ МТИ',
        rows: [[117, 128]],
        title: { source: ['C', 'D'], target: ['B', 'C'] },
    },
    // MAP: college (7-26), bachelor (32-65) and master (72-79).
    {
        sheet: 'МАП',
        column: 'M',
        relation: 'methodical_base',
        targetSheet: 'МБ МАП',
        rows: [[7, 26]],
        title: { source: ['D'], target: ['B'] },
    },
    {
        sheet: 'МАП',
        column: 'O',
        relation: 'methodical_base',
        targetSheet: 'МБ МАП',
        rows: [[32, 65]],
        title: { source: ['D', 'E'], target: ['A', 'B'] },
    },
    {
        sheet: 'МАП',
        column: 'L',
        relation: 'methodical_base',
        targetSheet: 'МБ МАП',
        rows: [[72, 79]],
        title: { source: ['D', 'E'], target: ['A', 'B'] },
    },
    // Partner universities: the links are exported as `null!4:4`, the target is the rule's sheet.
    {
        sheet: 'ЮФУБГИСПИГ',
        column: 'G',
        relation: 'methodical_base',
        targetSheet: 'МБ ЮФУБГИСПИГ',
        title: { source: ['B'], target: ['B'] },
    },
];
