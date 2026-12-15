import { describe, expect, it } from 'vitest';
import { DocxEditOperation, type DocxEditOperationInput } from '../../domain/docx-edit-operation';
import { EditOperationError } from '../../domain/errors';

const reasonOf = (inputs: readonly DocxEditOperationInput[]): string | undefined => {
    try {
        DocxEditOperation.all(inputs);
    } catch (error) {
        if (error instanceof EditOperationError) return error.message;
        throw error;
    }
    return undefined;
};

describe('DocxEditOperation', () => {
    it('accepts every operation kind and defaults replace_text scope to all', () => {
        const operations = DocxEditOperation.all([
            { type: 'set_paragraph_text', paragraph: 3, text: 'Новый текст' },
            { type: 'set_table_cell', table: 1, row: 2, column: 3, text: '' },
            { type: 'replace_text', find: 'ООО', replace: 'АО' },
            { type: 'replace_text', find: 'a', replace: 'b', scope: 'paragraph', paragraph: 4 },
            { type: 'delete_paragraph', paragraph: 5 },
            { type: 'insert_paragraph_after', paragraph: 6, text: 'Пункт' },
        ]);

        expect(operations).toHaveLength(6);
        expect(operations[2]).toEqual({
            type: 'replace_text',
            find: 'ООО',
            replace: 'АО',
            scope: 'all',
        });
    });

    it('rejects an empty batch', () => {
        expect(reasonOf([])).toMatch(/хотя бы одна операция/);
    });

    it('limits the batch size', () => {
        const many = Array.from({ length: 201 }, (): DocxEditOperationInput => ({
            type: 'delete_paragraph',
            paragraph: 1,
        }));

        expect(reasonOf(many)).toMatch(/не больше 200/);
    });

    it('names the operation number (from 1) and the reason', () => {
        expect(
            reasonOf([
                { type: 'delete_paragraph', paragraph: 1 },
                { type: 'delete_paragraph', paragraph: 0 },
            ]),
        ).toBe('операция 2: номер абзаца должен быть целым числом от 1');
    });

    it.each<[string, DocxEditOperationInput, RegExp]>([
        [
            'empty paragraph text',
            { type: 'set_paragraph_text', paragraph: 1, text: '  ' },
            /текст не может быть пустым/,
        ],
        [
            'fractional paragraph',
            { type: 'set_paragraph_text', paragraph: 1.5, text: 'x' },
            /номер абзаца/,
        ],
        [
            'bad table address',
            { type: 'set_table_cell', table: 1, row: 0, column: 1, text: 'x' },
            /номер строки/,
        ],
        [
            'empty search phrase',
            { type: 'replace_text', find: '', replace: 'x' },
            /искомая фраза не может быть пустой/,
        ],
        [
            'paragraph scope without paragraph',
            { type: 'replace_text', find: 'a', replace: 'b', scope: 'paragraph' },
            /нужен номер абзаца/,
        ],
        [
            'paragraph given with scope all',
            { type: 'replace_text', find: 'a', replace: 'b', scope: 'all', paragraph: 2 },
            /только при scope=paragraph/,
        ],
        [
            'control characters in text',
            { type: 'insert_paragraph_after', paragraph: 1, text: 'a\u0000b' },
            /недопустимые управляющие символы/,
        ],
    ])('rejects %s', (_name, input, reason) => {
        expect(reasonOf([input])).toMatch(reason);
    });

    it('allows tabs and line breaks in text', () => {
        expect(
            reasonOf([{ type: 'set_paragraph_text', paragraph: 1, text: 'a\tb\nc' }]),
        ).toBeUndefined();
    });
});
