import { EditOperationError } from './errors';

export const MAX_EDIT_OPERATIONS = 200;

export type DocxEditOperation =
    | { type: 'set_paragraph_text'; paragraph: number; text: string }
    | { type: 'set_table_cell'; table: number; row: number; column: number; text: string }
    | {
          type: 'replace_text';
          find: string;
          replace: string;
          scope: 'all' | 'paragraph';
          paragraph?: number;
      }
    | { type: 'delete_paragraph'; paragraph: number }
    | { type: 'insert_paragraph_after'; paragraph: number; text: string };

export type DocxEditOperationInput =
    | { type: 'set_paragraph_text'; paragraph: number; text: string }
    | { type: 'set_table_cell'; table: number; row: number; column: number; text: string }
    | {
          type: 'replace_text';
          find: string;
          replace: string;
          scope?: 'all' | 'paragraph';
          paragraph?: number;
      }
    | { type: 'delete_paragraph'; paragraph: number }
    | { type: 'insert_paragraph_after'; paragraph: number; text: string };

// eslint-disable-next-line no-control-regex -- ищем именно управляющие символы, недопустимые в XML
const FORBIDDEN_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/;

/** Операция точечной правки docx: проверка аргументов до обращения к файлу. Номера с 1, как в `docx_read`. */
export const DocxEditOperation = {
    /** Проверяет пачку целиком; ошибка называет номер операции (с 1) и причину. */
    all(inputs: readonly DocxEditOperationInput[]): DocxEditOperation[] {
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

function normalize(input: DocxEditOperationInput): DocxEditOperation {
    if (input.type !== 'replace_text') return input;
    return { ...input, scope: input.scope ?? 'all' };
}

function index(value: number, what: string): string | undefined {
    return Number.isInteger(value) && value >= 1
        ? undefined
        : `номер ${what} должен быть целым числом от 1`;
}

function text(value: string, what: string, allowEmpty: boolean): string | undefined {
    if (!allowEmpty && value.trim().length === 0) return `${what} не может быть пустым`;
    if (FORBIDDEN_CHARS.test(value)) return `${what}: недопустимые управляющие символы`;
    return undefined;
}

function check(input: DocxEditOperationInput): string | undefined {
    switch (input.type) {
        case 'set_paragraph_text':
            return index(input.paragraph, 'абзаца') ?? text(input.text, 'текст', false);
        case 'insert_paragraph_after':
            return index(input.paragraph, 'абзаца') ?? text(input.text, 'текст', false);
        case 'set_table_cell':
            return (
                index(input.table, 'таблицы') ??
                index(input.row, 'строки') ??
                index(input.column, 'столбца') ??
                text(input.text, 'текст', true)
            );
        case 'delete_paragraph':
            return index(input.paragraph, 'абзаца');
        case 'replace_text': {
            const scope = input.scope ?? 'all';
            if (input.find.length === 0) return 'искомая фраза не может быть пустой';
            const bad =
                text(input.find, 'искомая фраза', true) ?? text(input.replace, 'замена', true);
            if (bad !== undefined) return bad;
            if (scope === 'paragraph') {
                if (input.paragraph === undefined) return 'для scope=paragraph нужен номер абзаца';
                return index(input.paragraph, 'абзаца');
            }
            return input.paragraph === undefined
                ? undefined
                : 'номер абзаца допустим только при scope=paragraph';
        }
        default:
            return 'неизвестный тип операции';
    }
}
