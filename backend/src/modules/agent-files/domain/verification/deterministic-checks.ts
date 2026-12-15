import { type PageAnalysis } from '../ports/page-rasterizer.port';
import { DocumentIssue } from './document-issue';
import { type OfficeFileKind } from './office-file-kind';

/** Пересчитанная ячейка таблицы. */
export interface CellValue {
    sheet: string;
    /** Адрес A1. */
    address: string;
    value: string;
}

export interface DeterministicInput {
    kind: OfficeFileKind;
    /** Все страницы или слайды файла. */
    pages: readonly PageAnalysis[];
    /** Ячейки таблицы после пересчёта. */
    cells?: readonly CellValue[];
}

const FORMULA_ERRORS = ['#REF!', '#DIV/0!', '#VALUE!', '#NAME?', '#N/A', '#NUM!'];
const MARKER = /\{\{[^}]+\}\}/g;

function markers(text: string): string[] {
    return text.match(MARKER) ?? [];
}

const issue = (
    kind: string,
    description: string,
    page: number | null = null,
    location: string | null = null,
): DocumentIssue =>
    DocumentIssue.of({ source: 'deterministic', kind, page, location, description });

/** Проверки по всему файлу без модели. */
// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- статический доменный сервис
export class DeterministicChecks {
    static run(input: DeterministicInput): DocumentIssue[] {
        const out: DocumentIssue[] = [];

        for (const cell of input.cells ?? []) {
            const location = `${cell.sheet}!${cell.address}`;
            const trimmed = cell.value.trim();
            if (FORMULA_ERRORS.includes(trimmed)) {
                out.push(issue('formula_error', `ошибка формулы ${trimmed}`, null, location));
            }
            for (const m of markers(cell.value)) {
                out.push(issue('placeholder_marker', `незаполненный маркер ${m}`, null, location));
            }
        }

        const isSlides = input.kind === 'presentation';
        for (const page of input.pages) {
            for (const m of markers(page.text)) {
                out.push(issue('placeholder_marker', `незаполненный маркер ${m}`, page.page));
            }
            if (page.blank) {
                out.push(
                    isSlides
                        ? issue('empty_slide', 'слайд пуст', page.page)
                        : issue('empty_page', 'страница пуста', page.page),
                );
            }
        }
        return out;
    }
}
