import { type GoogleFileKind } from '../google/google-file-kind';
import { DocumentIssue } from './document-issue';

export interface SheetContent {
    name: string;
    /** Значения построчно, начиная с A1. */
    rows: readonly (readonly string[])[];
}
export interface SlideContent {
    number: number;
    text: string;
    imageCount: number;
    chartCount: number;
}
export interface PageContent {
    number: number;
    text: string;
    nearlyBlank: boolean;
}
export interface DeterministicInput {
    kind: GoogleFileKind;
    sheets?: readonly SheetContent[];
    slides?: readonly SlideContent[];
    pages?: readonly PageContent[];
    text: string;
}

const FORMULA_ERRORS = ['#REF!', '#DIV/0!', '#VALUE!', '#NAME?', '#N/A', '#NUM!', '#ERROR!'];
const MARKER = /\{\{[^}]+\}\}/g;

function columnLetters(index: number): string {
    let n = index + 1;
    let s = '';
    while (n > 0) {
        const r = (n - 1) % 26;
        s = String.fromCharCode(65 + r) + s;
        n = Math.floor((n - 1) / 26);
    }
    return s;
}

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

        for (const sheet of input.sheets ?? []) {
            sheet.rows.forEach((row, r) => {
                row.forEach((value, c) => {
                    const cell = `${sheet.name}!${columnLetters(c)}${String(r + 1)}`;
                    const trimmed = value.trim();
                    if (FORMULA_ERRORS.includes(trimmed)) {
                        out.push(issue('formula_error', `ошибка формулы ${trimmed}`, null, cell));
                    }
                    for (const m of markers(value)) {
                        out.push(
                            issue('placeholder_marker', `незаполненный маркер ${m}`, null, cell),
                        );
                    }
                });
            });
        }

        for (const slide of input.slides ?? []) {
            for (const m of markers(slide.text)) {
                out.push(issue('placeholder_marker', `незаполненный маркер ${m}`, slide.number));
            }
            if (slide.text.trim() === '' && slide.imageCount === 0 && slide.chartCount === 0) {
                out.push(
                    issue(
                        'empty_slide',
                        'слайд пуст: нет текста, изображений и диаграмм',
                        slide.number,
                    ),
                );
            }
        }

        for (const page of input.pages ?? []) {
            if (page.text.trim() === '' && page.nearlyBlank) {
                out.push(issue('empty_page', 'страница пуста', page.number));
            }
        }

        for (const m of markers(input.text)) {
            out.push(issue('placeholder_marker', `незаполненный маркер ${m}`));
        }
        return out;
    }
}
