import { describe, expect, it } from 'vitest';
import { DeterministicChecks } from '../../../domain/verification/deterministic-checks';

describe('DeterministicChecks.run', () => {
    it.each(['#REF!', '#DIV/0!', '#VALUE!', '#NAME?', '#N/A', '#NUM!', '#ERROR!'])(
        'находит %s с листом и ячейкой A1',
        (err) => {
            const issues = DeterministicChecks.run({
                kind: 'spreadsheet',
                text: '',
                sheets: [
                    {
                        name: 'Итоги',
                        rows: [
                            ['a', 'b'],
                            ['c', err],
                        ],
                    },
                ],
            });
            expect(issues).toHaveLength(1);
            expect(issues[0].source).toBe('deterministic');
            expect(issues[0].location).toBe('Итоги!B2');
            expect(issues[0].description).toContain(err);
        },
    );

    it('A1 для столбцов после Z', () => {
        const row = Array(28).fill('');
        row[27] = '#N/A';
        const issues = DeterministicChecks.run({
            kind: 'spreadsheet',
            text: '',
            sheets: [{ name: 'S', rows: [row] }],
        });
        expect(issues[0].location).toBe('S!AB1');
    });

    it('маркеры {{…}} в ячейках и в тексте документа', () => {
        const sheet = DeterministicChecks.run({
            kind: 'spreadsheet',
            text: '',
            sheets: [{ name: 'S', rows: [['ok', 'Привет {{name}}']] }],
        });
        expect(sheet).toHaveLength(1);
        expect(sheet[0].location).toBe('S!B1');
        const doc = DeterministicChecks.run({
            kind: 'document',
            text: 'Уважаемый {{client}}, договор {{num}}',
        });
        expect(doc).toHaveLength(2);
        expect(doc[0].description).toContain('{{client}}');
    });

    it('маркеры в слайдах с номером', () => {
        const issues = DeterministicChecks.run({
            kind: 'presentation',
            text: '',
            slides: [{ number: 2, text: 'Итог {{total}}', imageCount: 0, chartCount: 0 }],
        });
        expect(issues).toHaveLength(1);
        expect(issues[0].page).toBe(2);
    });

    it('пустые слайды: нет текста, изображений и диаграмм', () => {
        const issues = DeterministicChecks.run({
            kind: 'presentation',
            text: '',
            slides: [
                { number: 1, text: '  ', imageCount: 0, chartCount: 0 },
                { number: 2, text: '', imageCount: 1, chartCount: 0 },
                { number: 3, text: '', imageCount: 0, chartCount: 1 },
                { number: 4, text: 'Текст', imageCount: 0, chartCount: 0 },
            ],
        });
        expect(issues.map((i) => i.page)).toEqual([1]);
        expect(issues[0].kind).toBe('empty_slide');
    });

    it('пустые страницы: нет текста и почти однотонная', () => {
        const issues = DeterministicChecks.run({
            kind: 'document',
            text: '',
            pages: [
                { number: 1, text: 'Текст', nearlyBlank: false },
                { number: 2, text: '', nearlyBlank: true },
                { number: 3, text: '', nearlyBlank: false },
                { number: 4, text: 'x', nearlyBlank: true },
            ],
        });
        expect(issues.map((i) => i.page)).toEqual([2]);
        expect(issues[0].kind).toBe('empty_page');
    });

    it('чистый файл без замечаний', () => {
        expect(DeterministicChecks.run({ kind: 'document', text: 'Всё хорошо' })).toEqual([]);
    });
});
