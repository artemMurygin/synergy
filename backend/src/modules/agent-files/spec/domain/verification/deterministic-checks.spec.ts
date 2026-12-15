import { describe, expect, it } from 'vitest';
import { DeterministicChecks } from '../../../domain/verification/deterministic-checks';

const page = (
    n: number,
    text = 'Текст',
    blank = false,
): { page: number; text: string; blank: boolean } => ({
    page: n,
    text,
    blank,
});

describe('DeterministicChecks.run', () => {
    it.each(['#REF!', '#DIV/0!', '#VALUE!', '#NAME?', '#N/A', '#NUM!'])(
        'находит %s с листом и ячейкой',
        (err) => {
            const issues = DeterministicChecks.run({
                kind: 'spreadsheet',
                pages: [page(1)],
                cells: [
                    { sheet: 'Итоги', address: 'A1', value: 'ok' },
                    { sheet: 'Итоги', address: 'B2', value: err },
                ],
            });
            expect(issues).toHaveLength(1);
            expect(issues[0].source).toBe('deterministic');
            expect(issues[0].kind).toBe('formula_error');
            expect(issues[0].location).toBe('Итоги!B2');
            expect(issues[0].description).toContain(err);
        },
    );

    it('маркеры {{…}} в ячейках с адресом', () => {
        const issues = DeterministicChecks.run({
            kind: 'spreadsheet',
            pages: [page(1)],
            cells: [{ sheet: 'S', address: 'AB1', value: 'Привет {{name}}' }],
        });
        expect(issues).toHaveLength(1);
        expect(issues[0].kind).toBe('placeholder_marker');
        expect(issues[0].location).toBe('S!AB1');
    });

    it('маркеры в тексте страниц документа с номером страницы', () => {
        const issues = DeterministicChecks.run({
            kind: 'document',
            pages: [page(1), page(2, 'Уважаемый {{client}}, договор {{num}}')],
        });
        expect(issues).toHaveLength(2);
        expect(issues.every((i) => i.page === 2)).toBe(true);
        expect(issues[0].description).toContain('{{client}}');
    });

    it('маркеры в слайдах с номером слайда', () => {
        const issues = DeterministicChecks.run({
            kind: 'presentation',
            pages: [page(1), page(2), page(3, 'Итог {{total}}')],
        });
        expect(issues).toHaveLength(1);
        expect(issues[0].page).toBe(3);
    });

    it('пустые слайды по blank', () => {
        const issues = DeterministicChecks.run({
            kind: 'presentation',
            pages: [page(1, '', true), page(2, '', false), page(3, 'Т', false), page(4, '', true)],
        });
        expect(issues.map((i) => i.page)).toEqual([1, 4]);
        expect(issues[0].kind).toBe('empty_slide');
    });

    it('пустые страницы документа по blank', () => {
        const issues = DeterministicChecks.run({
            kind: 'document',
            pages: [page(1), page(2, '', true)],
        });
        expect(issues.map((i) => i.page)).toEqual([2]);
        expect(issues[0].kind).toBe('empty_page');
    });

    it('проверки идут по всем страницам, а не только выбранным', () => {
        const pages = Array.from({ length: 50 }, (_, i) => page(i + 1));
        pages[39] = page(40, '{{x}}');
        const issues = DeterministicChecks.run({ kind: 'document', pages });
        expect(issues.map((i) => i.page)).toEqual([40]);
    });

    it('чистый файл без замечаний', () => {
        expect(DeterministicChecks.run({ kind: 'document', pages: [page(1)] })).toEqual([]);
    });
});
