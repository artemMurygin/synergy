import { MAX_EDIT_OPERATIONS } from '../docx-edit-operation';
import { EditOperationError } from '../errors';

/**
 * Операции точечной правки pptx. Номера слайдов — с 1 и относятся к состоянию после предыдущих
 * операций пачки; фигуры и таблицы адресуются по `id` из `pptx_read`.
 */
export type PptxEditOperation =
    | { type: 'set_shape_text'; slide: number; shape: number; paragraphs: string[] }
    | {
          type: 'set_table_cell';
          slide: number;
          table: number;
          row: number;
          column: number;
          text: string;
      }
    | { type: 'replace_text'; find: string; replace: string; slide?: number }
    | { type: 'delete_slide'; slide: number }
    | { type: 'duplicate_slide'; slide: number; after: number }
    | { type: 'move_slide'; slide: number; to: number };

export type PptxEditOperationInput =
    | { type: 'set_shape_text'; slide: number; shape: number; paragraphs: readonly string[] }
    | {
          type: 'set_table_cell';
          slide: number;
          table: number;
          row: number;
          column: number;
          text: string;
      }
    | { type: 'replace_text'; find: string; replace: string; slide?: number }
    | { type: 'delete_slide'; slide: number }
    | { type: 'duplicate_slide'; slide: number; after?: number }
    | { type: 'move_slide'; slide: number; to: number };

// eslint-disable-next-line no-control-regex -- ищем именно управляющие символы, недопустимые в XML
const FORBIDDEN_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/;

/** Операция точечной правки pptx: проверка аргументов до обращения к файлу. */
export const PptxEditOperation = {
    /** Проверяет пачку целиком; ошибка называет номер операции (с 1) и причину. */
    all(inputs: readonly PptxEditOperationInput[]): PptxEditOperation[] {
        if (inputs.length === 0) {
            throw new EditOperationError(1, 'нужна хотя бы одна операция правки');
        }
        if (inputs.length > MAX_EDIT_OPERATIONS) {
            throw new EditOperationError(
                MAX_EDIT_OPERATIONS + 1,
                `в одном вызове не больше ${String(MAX_EDIT_OPERATIONS)} операций`,
            );
        }
        return inputs.map((input, index) => {
            const reason = check(input);
            if (reason !== undefined) throw new EditOperationError(index + 1, reason);
            return normalize(input);
        });
    },
};

function normalize(input: PptxEditOperationInput): PptxEditOperation {
    switch (input.type) {
        case 'set_shape_text':
            return { ...input, paragraphs: [...input.paragraphs] };
        case 'duplicate_slide':
            return { ...input, after: input.after ?? input.slide };
        case 'set_table_cell':
        case 'replace_text':
        case 'delete_slide':
        case 'move_slide':
            return input;
    }
}

function index(value: number, what: string, min = 1): string | undefined {
    return Number.isInteger(value) && value >= min
        ? undefined
        : `номер ${what} должен быть целым числом от ${String(min)}`;
}

function text(value: string, what: string, allowEmpty: boolean): string | undefined {
    if (!allowEmpty && value.trim().length === 0) return `${what} не может быть пустым`;
    if (FORBIDDEN_CHARS.test(value)) return `${what}: недопустимые управляющие символы`;
    return undefined;
}

function check(input: PptxEditOperationInput): string | undefined {
    switch (input.type) {
        case 'set_shape_text': {
            const bad = index(input.slide, 'слайда') ?? index(input.shape, 'фигуры', 0);
            if (bad !== undefined) return bad;
            if (input.paragraphs.length === 0) return 'нужен хотя бы один абзац';
            for (const paragraph of input.paragraphs) {
                const reason = text(paragraph, 'абзац', true);
                if (reason !== undefined) return reason;
            }
            return undefined;
        }
        case 'set_table_cell':
            return (
                index(input.slide, 'слайда') ??
                index(input.table, 'таблицы', 0) ??
                index(input.row, 'строки') ??
                index(input.column, 'столбца') ??
                text(input.text, 'текст', true)
            );
        case 'replace_text':
            if (input.find.length === 0) return 'искомая фраза не может быть пустой';
            return (
                text(input.find, 'искомая фраза', true) ??
                text(input.replace, 'замена', true) ??
                (input.slide === undefined ? undefined : index(input.slide, 'слайда'))
            );
        case 'delete_slide':
            return index(input.slide, 'слайда');
        case 'duplicate_slide':
            return (
                index(input.slide, 'слайда') ??
                (input.after === undefined ? undefined : index(input.after, 'слайда «после»', 0))
            );
        case 'move_slide':
            return index(input.slide, 'слайда') ?? index(input.to, 'новой позиции');
        default:
            return 'неизвестный тип операции';
    }
}
