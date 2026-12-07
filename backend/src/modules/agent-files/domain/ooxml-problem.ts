export type OoxmlProblemKind = 'not-zip' | 'missing-part' | 'bad-xml' | 'uncalculated-formulas';

export interface OoxmlProblem {
    kind: OoxmlProblemKind;
    /** Часть пакета или адрес ячейки; пояснение для агента. */
    detail: string;
}
