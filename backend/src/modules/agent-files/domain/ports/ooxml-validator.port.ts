import type { OoxmlProblem } from '../ooxml-problem';

/** Структурная проверка xlsx/docx; пустой массив — пакет корректен. */
export abstract class OoxmlValidatorPort {
    abstract validate(
        data: Buffer,
        kind: 'xlsx' | 'docx',
        ignoreCells?: string[],
    ): Promise<OoxmlProblem[]>;
}
