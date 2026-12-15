import { describe, expect, it } from 'vitest';
import { EditOperationError } from '../../../domain/errors';
import { PptxEditOperation } from '../../../domain/presentation/pptx-edit-operation';

const reason = (inputs: Parameters<typeof PptxEditOperation.all>[0]): string => {
    try {
        PptxEditOperation.all(inputs);
    } catch (error) {
        if (error instanceof EditOperationError) return error.message;
        throw error;
    }
    throw new Error('ошибки не было');
};

describe('PptxEditOperation.all', () => {
    it('принимает корректные операции и подставляет after по умолчанию', () => {
        const operations = PptxEditOperation.all([
            { type: 'set_shape_text', slide: 1, shape: 2, paragraphs: ['Привет'] },
            { type: 'set_table_cell', slide: 1, table: 4, row: 1, column: 2, text: '5' },
            { type: 'replace_text', find: 'a', replace: 'b' },
            { type: 'delete_slide', slide: 3 },
            { type: 'duplicate_slide', slide: 4 },
            { type: 'move_slide', slide: 2, to: 1 },
        ]);
        expect(operations[4]).toEqual({ type: 'duplicate_slide', slide: 4, after: 4 });
    });

    it('пустая пачка и слишком большая пачка отклоняются', () => {
        expect(reason([])).toBe('операция 1: нужна хотя бы одна операция правки');
        expect(
            reason(
                Array.from({ length: 201 }, () => ({ type: 'delete_slide' as const, slide: 1 })),
            ),
        ).toContain('операция 201');
    });

    it('ошибка называет номер операции и причину', () => {
        expect(
            reason([
                { type: 'delete_slide', slide: 1 },
                { type: 'move_slide', slide: 0, to: 1 },
            ]),
        ).toBe('операция 2: номер слайда должен быть целым числом от 1');
    });

    it('проверяет текст и аргументы', () => {
        expect(reason([{ type: 'set_shape_text', slide: 1, shape: 2, paragraphs: [] }])).toContain(
            'хотя бы один абзац',
        );
        expect(reason([{ type: 'replace_text', find: '', replace: 'x' }])).toContain(
            'не может быть пустой',
        );
        expect(reason([{ type: 'replace_text', find: 'a', replace: 'b', slide: 0 }])).toContain(
            'номер слайда',
        );
        expect(
            reason([
                { type: 'set_table_cell', slide: 1, table: 2, row: 1, column: 1, text: 'a\u0001' },
            ]),
        ).toContain('управляющие символы');
        expect(reason([{ type: 'duplicate_slide', slide: 1, after: -1 }])).toContain('«после»');
    });
});
