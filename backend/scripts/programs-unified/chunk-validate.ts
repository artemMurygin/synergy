import type { ChunkInput } from './extract-input';
import type { BatchValue } from './sheet-merge';
import type { FieldInfo } from './summary-table';
import { isDashPlaceholder, validateValues, type ExtractedValue, type ExtractMethod } from './value-validator';

/** Ответ агента извлечения: `chunk-NN.output.json`. */
export interface ChunkOutput {
    readonly chunk: number;
    readonly programs: readonly {
        readonly manifestId: string;
        /** Строка не программа или не переносится: причина вместо значений. */
        readonly dropReason?: string;
        readonly values?: readonly BatchValue[];
    }[];
}

export interface ValidatedProgram {
    readonly manifestId: string;
    readonly existingProgramId?: string;
    readonly dropReason?: string;
    readonly values: BatchValue[];
    /** ID полей, которые эксперт проверяет всегда (`выведено`, D10). */
    readonly expertReview: string[];
}

export interface ChunkRejection {
    readonly manifestId: string;
    readonly fieldId: string;
    readonly value: string;
    readonly source: string;
    readonly method: string;
    readonly code: string;
    readonly reason: string;
}

export interface ValidatedChunk {
    readonly chunk: number;
    readonly programs: ValidatedProgram[];
    readonly rejected: ChunkRejection[];
    readonly summary: {
        readonly programs: number;
        readonly dropped: number;
        readonly passed: number;
        readonly rejected: number;
        readonly missingPrograms: string[];
    };
}

export const METHODS: readonly ExtractMethod[] = ['скопировано', 'разобрано', 'протянуто', 'по ссылке', 'выведено'];

/** Поля, которые ставит слияние, а не агент. */
const RESERVED_FIELDS = new Set(['program.id', 'service.batch', 'service.review_status']);

/**
 * Проверка ответа агента по входу чанка (D6, D9): ячейка-источник должна быть среди ячеек входа (строка
 * прайса, связанные строки МБ, заголовок факультета для `протянуто`), поле — в `fields.json` или среди
 * предложенных новых полей, способ — из списка, гиперссылка — у ячейки-источника. Пустые значения не пишутся.
 * Значение поля-справочника (`dictionary`: «Вуз», «Уровень») — только одно из значений словаря эксперта.
 */
export function validateChunk(
    input: ChunkInput,
    output: ChunkOutput,
    fields: readonly FieldInfo[],
    proposedFieldIds: ReadonlySet<string> = new Set(),
    dictionary: Readonly<Record<string, readonly string[]>> = {},
): ValidatedChunk {
    const kinds = new Map(fields.map((f) => [f.id, f.kind]));
    const programsById = new Map(input.programs.map((p) => [p.manifestId, p]));
    const rejected: ChunkRejection[] = [];
    const programs: ValidatedProgram[] = [];
    const seen = new Set<string>();

    for (const out of output.programs) {
        const program = programsById.get(out.manifestId);
        const reject = (v: BatchValue, code: string, reason: string): void => {
            rejected.push({ manifestId: out.manifestId, fieldId: v.fieldId, value: v.value, source: v.source, method: v.method, code, reason });
        };
        if (!program) {
            for (const v of out.values ?? []) reject(v, 'unknown-program', `строки ${out.manifestId} нет во входе чанка`);
            continue;
        }
        if (seen.has(out.manifestId)) {
            for (const v of out.values ?? []) reject(v, 'duplicate-program', `программа ${out.manifestId} повторяется в ответе`);
            continue;
        }
        seen.add(out.manifestId);
        const existing = program.existingProgramId ? { existingProgramId: program.existingProgramId } : {};
        if (out.dropReason?.trim()) {
            programs.push({ manifestId: out.manifestId, ...existing, dropReason: out.dropReason.trim(), values: [], expertReview: [] });
            continue;
        }

        const cells = new Map<string, { value: string; header: string; hyperlinks: readonly string[] }>();
        for (const c of [...program.cells, ...program.related.flatMap((r) => r.cells)]) cells.set(c.ref, { value: c.value, header: c.header, hyperlinks: c.hyperlinks ?? [] });
        const headerRefs = new Set<string>();
        if (program.facultyHeader) {
            headerRefs.add(program.facultyHeader.ref);
            cells.set(program.facultyHeader.ref, { value: program.facultyHeader.text, header: '', hyperlinks: [] });
        }

        const candidates: { value: BatchValue; item: ExtractedValue }[] = [];
        const fieldsSeen = new Set<string>();
        for (const v of out.values ?? []) {
            if (v.value.trim() === '') continue;
            if (isDashPlaceholder(v.value)) {
                reject(v, 'dash-placeholder', 'прочерк = пусто (решение пользователя): поле не заполняется');
                continue;
            }
            if (RESERVED_FIELDS.has(v.fieldId)) {
                reject(v, 'reserved-field', `поле ${v.fieldId} ставит слияние, а не агент`);
                continue;
            }
            if (!kinds.has(v.fieldId) && !proposedFieldIds.has(v.fieldId)) {
                reject(v, 'unknown-field', `поля ${v.fieldId} нет в fields.json и среди предложенных новых полей`);
                continue;
            }
            if (!METHODS.includes(v.method as ExtractMethod)) {
                reject(v, 'unknown-method', `способ «${v.method}» не из списка: ${METHODS.join(' | ')}`);
                continue;
            }
            const allowed = dictionary[v.fieldId] ?? [];
            if (allowed.length > 0 && !allowed.includes(v.value.trim())) {
                reject(v, 'not-in-dictionary', `«${v.value}» нет в словаре эксперта поля ${v.fieldId}: ${allowed.join(' | ')}`);
                continue;
            }
            if (fieldsSeen.has(v.fieldId)) {
                reject(v, 'duplicate-field', `поле ${v.fieldId} уже заполнено у этой программы`);
                continue;
            }
            const cell = cells.get(v.source);
            if (v.method !== 'выведено' && !cell) {
                reject(v, 'source-not-in-input', `ячейки ${v.source || '(пусто)'} нет во входе программы`);
                continue;
            }
            if (v.hyperlink && !cell?.hyperlinks.includes(v.hyperlink)) {
                reject(v, 'hyperlink-not-in-cell', `у ячейки ${v.source} нет гиперссылки ${v.hyperlink}`);
                continue;
            }
            fieldsSeen.add(v.fieldId);
            candidates.push({
                value: v,
                item: {
                    programId: out.manifestId,
                    field: v.fieldId,
                    kind: kinds.get(v.fieldId) ?? 'text',
                    value: v.value,
                    source: v.source,
                    method: v.method as ExtractMethod,
                    ...(v.note ? { note: v.note } : {}),
                },
            });
        }

        const result = validateValues(
            candidates.map((c) => c.item),
            { cellText: (ref) => cells.get(ref)?.value, headerRefs, headerText: (ref) => cells.get(ref)?.header },
        );
        const passed = new Set(result.passed.map((p) => p.item));
        for (const r of result.rejected) {
            const original = candidates.find((c) => c.item === r.item)!.value;
            reject(original, r.code, r.reason);
        }
        const values = candidates.filter((c) => passed.has(c.item)).map((c) => c.value);
        programs.push({
            manifestId: out.manifestId,
            ...existing,
            values,
            expertReview: values.filter((v) => v.method === 'выведено').map((v) => v.fieldId),
        });
    }

    const missingPrograms = input.programs.filter((p) => !seen.has(p.manifestId)).map((p) => p.manifestId);
    return {
        chunk: input.chunk,
        programs,
        rejected,
        summary: {
            programs: programs.length,
            dropped: programs.filter((p) => p.dropReason).length,
            passed: programs.reduce((n, p) => n + p.values.length, 0),
            rejected: rejected.length,
            missingPrograms,
        },
    };
}
