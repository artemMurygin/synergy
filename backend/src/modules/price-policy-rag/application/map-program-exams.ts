import type { ProgramExamKind, ProgramExamRow } from '../domain/catalog-plan';
import type { SourceRecord } from '../domain/catalog-source';
import { normalizeEmpty } from '../domain/normalization/empty-value';
import { generateUuid, type IdGenerator } from './id-generator';

/** Колонки листа программ -> (база, вид) испытания; порядок задаёт порядок строк. */
const EXAM_COLUMNS: readonly {
    readonly fieldId: string;
    readonly admissionBaseCode: string | null;
    readonly kind: ProgramExamKind;
}[] = [
    { fieldId: 'exam.grade11.required', admissionBaseCode: 'grade11', kind: 'required' },
    { fieldId: 'exam.grade11.choice', admissionBaseCode: 'grade11', kind: 'choice' },
    { fieldId: 'exam.spo.all', admissionBaseCode: 'spo', kind: 'all' },
    { fieldId: 'exam.vo.all', admissionBaseCode: 'vo', kind: 'all' },
    { fieldId: 'exam.any.all', admissionBaseCode: null, kind: 'all' },
    { fieldId: 'exam.audition', admissionBaseCode: null, kind: 'audition' },
];

/** Локальное правило колонок exam.*: заглушка «нет» (без учёта регистра) — не испытание. */
function examText(raw: string | undefined): string | null {
    const value = normalizeEmpty(raw);
    return value === null || value.toLowerCase() === 'нет' ? null : value;
}

/** Вступительные испытания программы: сырой текст колонок `exam.*`, без разбора. */
export function mapProgramExams(
    record: SourceRecord,
    programId: string,
    ids: IdGenerator = generateUuid,
): ProgramExamRow[] {
    const rows: ProgramExamRow[] = [];
    for (const column of EXAM_COLUMNS) {
        const text = examText(record.cells.get(column.fieldId)?.value);
        if (text === null) continue;
        rows.push({
            id: ids(),
            programId,
            admissionBaseCode: column.admissionBaseCode,
            kind: column.kind,
            text,
        });
    }
    return rows;
}
