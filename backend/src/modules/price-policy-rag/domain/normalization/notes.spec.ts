import { describe, expect, it } from 'vitest';
import { buildNotes } from './notes';

describe('buildNotes', () => {
    it('«подпись: значение» через перевод строки, порядок сохраняется', () => {
        expect(
            buildNotes([
                { label: 'Профессия СПО', value: 'Повар' },
                { label: 'Срок с ПО', value: '3 г.' },
            ]),
        ).toBe('Профессия СПО: Повар\nСрок с ПО: 3 г.');
    });

    it('пустые значения пропускаются', () => {
        expect(
            buildNotes([
                { label: 'A', value: ' - ' },
                { label: 'B', value: 'x' },
                { label: 'C', value: '' },
            ]),
        ).toBe('B: x');
    });

    it('нет записей -> null', () => {
        expect(buildNotes([])).toBeNull();
        expect(buildNotes([{ label: 'A', value: '' }])).toBeNull();
    });
});
