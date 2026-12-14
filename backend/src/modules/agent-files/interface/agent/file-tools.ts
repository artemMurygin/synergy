import { tool } from 'langchain';
import type { PinoLogger } from 'nestjs-pino';
import { z } from 'zod';
import type { AgentRunContext } from '../../../../shared/agent-capability';
import type { DocxUseCases } from '../../application/docx.use-cases';
import type { ImportFileUseCase } from '../../application/import-file.use-case';
import type { PublishFileUseCase } from '../../application/publish-file.use-case';
import type { ViewImageUseCase } from '../../application/view-image.use-case';
import type { WorkspaceFilesUseCases } from '../../application/workspace-files.use-cases';
import type { XlsxUseCases } from '../../application/xlsx.use-cases';
import { WorkspaceError } from '../../domain/errors';
import { SheetSpec } from '../../domain/sheet-spec';

/** Зависимости инструментов файлов: только use cases; `viewImage` = null, если нет VISION_MODEL. */
export interface FileToolsDeps {
    readonly viewImage: ViewImageUseCase | null;
    readonly importFile: ImportFileUseCase;
    readonly files: WorkspaceFilesUseCases;
    readonly xlsx: XlsxUseCases;
    readonly docx: DocxUseCases;
    readonly publish: PublishFileUseCase;
}

const FILE_NAME = z.string().min(1).max(255);

const cell = z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.null(),
    z.strictObject({ formula: z.string().min(1) }),
    z.strictObject({ date: z.string().min(8) }),
]);
const sheetSpec = z.strictObject({
    name: z.string().min(1).max(31),
    header: z.array(z.string()).min(1).max(50),
    rows: z.array(z.array(cell).max(50)).max(1000),
    columnWidths: z.array(z.number().positive().max(255)).max(50).optional(),
    freezeHeader: z.boolean().optional(),
});
const run = z.strictObject({
    text: z.string().min(1),
    bold: z.boolean().optional(),
    italic: z.boolean().optional(),
});
const docBlock = z.discriminatedUnion('type', [
    z.strictObject({ type: z.literal('heading'), level: z.number().int(), text: z.string() }),
    z.strictObject({ type: z.literal('paragraph'), runs: z.array(run).min(1).max(200) }),
    z.strictObject({
        type: z.literal('list'),
        ordered: z.boolean().optional(),
        items: z.array(z.string()).min(1).max(200),
    }),
    z.strictObject({
        type: z.literal('table'),
        header: z.array(z.string()).min(1).max(20),
        rows: z.array(z.array(z.string()).max(20)).max(200),
    }),
]);

const Schemas = {
    view_image: z.strictObject({
        fileId: z.string().min(1),
        question: z.string().max(1000).optional(),
    }),
    import_file: z.strictObject({ fileId: z.string().min(1) }),
    list_workspace: z.strictObject({}),
    read_text: z.strictObject({
        name: FILE_NAME,
        offset: z.number().int().min(0).optional(),
        length: z.number().int().positive().optional(),
    }),
    write_text: z.strictObject({ name: FILE_NAME, content: z.string() }),
    delete_file: z.strictObject({ name: FILE_NAME }),
    rename_file: z.strictObject({ name: FILE_NAME, newName: FILE_NAME }),
    xlsx_inspect: z.strictObject({ name: FILE_NAME }),
    xlsx_read: z.strictObject({
        name: FILE_NAME,
        sheet: z.string().min(1),
        range: z.string().min(1).optional(),
    }),
    xlsx_create: z.strictObject({ name: FILE_NAME, sheets: z.array(sheetSpec).min(1).max(20) }),
    xlsx_write: z.strictObject({
        name: FILE_NAME,
        sheet: z.string().min(1),
        range: z.string().min(1),
        values: z.array(z.array(cell).max(50)).min(1).max(1000),
    }),
    xlsx_sheet_add: z.strictObject({ name: FILE_NAME, sheet: sheetSpec }),
    xlsx_sheet_remove: z.strictObject({ name: FILE_NAME, sheet: z.string().min(1) }),
    docx_read: z.strictObject({ name: FILE_NAME, offset: z.number().int().min(0).optional() }),
    docx_create: z.strictObject({ name: FILE_NAME, blocks: z.array(docBlock).min(1).max(500) }),
    publish_file: z.strictObject({ name: FILE_NAME }),
} as const;

const DESCRIPTIONS: Record<keyof typeof Schemas, string> = {
    view_image:
        'Смотрит изображение-вложение пользователя и возвращает его текстовое описание и распознанный текст. Вход: fileId, question (необязателен, что именно узнать).',
    import_file:
        'Копирует вложение пользователя (документ или изображение) в рабочую папку. Вход: fileId. Возвращает имя файла в папке.',
    list_workspace: 'Список файлов рабочей папки: имя, размер, тип.',
    read_text:
        'Читает текстовый файл рабочей папки частями. Вход: name, offset, length. Ответ: text и nextOffset, если текст не закончился.',
    write_text: 'Записывает текстовый файл в рабочую папку. Вход: name, content.',
    delete_file: 'Удаляет файл из рабочей папки. Вход: name.',
    rename_file: 'Переименовывает файл в рабочей папке. Вход: name, newName.',
    xlsx_inspect: 'Список листов xlsx с числом строк и столбцов. Вход: name.',
    xlsx_read:
        'Читает значения диапазона листа xlsx. Вход: name, sheet, range (например A1:D20, необязателен). Ответ: rows и nextRange, если ответ усечён.',
    xlsx_create:
        'Создаёт новый xlsx. Вход: name (*.xlsx), sheets: [{name, header, rows, columnWidths?, freezeHeader?}]. Ячейка: строка, число, true/false, null, {formula} или {date} (ISO: 2026-11-23 или 2026-11-23T10:30:00Z; настоящая дата Excel, а не текст). Строки, начинающиеся с = + - @, остаются текстом.',
    xlsx_write:
        'Записывает значения в диапазон листа xlsx. Вход: name, sheet, range, values (строки ячеек).',
    xlsx_sheet_add: 'Добавляет лист в xlsx. Вход: name, sheet {name, header, rows, ...}.',
    xlsx_sheet_remove: 'Удаляет лист из xlsx. Вход: name, sheet.',
    docx_read:
        'Читает docx: заголовки, абзацы, списки и таблицы; рисунки только отмечаются. Вход: name, offset (индекс блока из nextOffset).',
    docx_create:
        'Создаёт новый docx. Вход: name (*.docx), blocks: heading {level 1-3, text}, paragraph {runs:[{text,bold?,italic?}]}, list {ordered?, items}, table {header, rows}.',
    publish_file:
        'Публикует файл рабочей папки (xlsx, docx и др. документы) пользователю. Вход: name. Возвращает вложение с fileId.',
};

const DROPPED_KEYWORDS = new Set([
    'additionalProperties',
    'required',
    'minimum',
    'maximum',
    'exclusiveMinimum',
    'exclusiveMaximum',
    'minItems',
    'maxItems',
    'minLength',
    'maxLength',
    'pattern',
    'format',
    'enum',
    'const',
]);

type Json = Record<string, unknown>;

function isJson(value: unknown): value is Json {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Схема для модели без жёстких ограничений: строгую проверку делает zod внутри инструмента, ошибки уходят текстом. */
function loosen(node: unknown): unknown {
    if (Array.isArray(node)) return node.map(loosen);
    if (!isJson(node)) return node;
    const out: Json = {};
    for (const [key, value] of Object.entries(node)) {
        if (DROPPED_KEYWORDS.has(key)) continue;
        if (key === 'properties' && isJson(value)) {
            out[key] = Object.fromEntries(Object.entries(value).map(([k, v]) => [k, loosen(v)]));
        } else {
            out[key === 'oneOf' ? 'anyOf' : key] = loosen(value);
        }
    }
    const allowed = Array.isArray(node.enum)
        ? node.enum
        : 'const' in node
          ? [node.const]
          : undefined;
    if (allowed !== undefined) out.description = `Допустимо: ${allowed.map(String).join(', ')}`;
    return out;
}

export function toJsonSchema(schema: z.ZodType): Json {
    const loosened = loosen(z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' }));
    if (!isJson(loosened)) throw new Error('JSON schema of a file tool must be an object');
    return loosened;
}

export function validationText(error: z.ZodError): string {
    const parts = error.issues.map((issue) => {
        const where = issue.path.length > 0 ? issue.path.join('.') : 'вход';
        if (issue.code === 'unrecognized_keys') {
            return `${where}: лишнее поле ${issue.keys.map((k) => `«${k}»`).join(', ')}`;
        }
        return `${where}: ${issue.message}`;
    });
    return `Ошибка входных данных: ${parts.join('; ')}`;
}

function errorText(
    error: unknown,
    tool: string,
    ctx: AgentRunContext,
    logger?: PinoLogger,
): string {
    if (error instanceof WorkspaceError) return `Ошибка: ${error.message}`;
    // Не доменная ошибка: агенту общий текст, причину пишем в лог слоем, который её обработал.
    logger?.error(
        { err: error, tool, userId: ctx.userId, threadId: ctx.threadId },
        'File tool failed',
    );
    return 'Ошибка: не удалось выполнить операцию с файлом, повторите позже';
}

const json = (value: unknown): string => JSON.stringify(value);

/** Инструменты специалиста по файлам. Пользователь берётся только из ctx; ошибки уходят агенту текстом. */
// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- tool() generics are inferred per tool
export function createFileTools(deps: FileToolsDeps, ctx: AgentRunContext, logger?: PinoLogger) {
    type Name = keyof typeof Schemas;
    const make = <S extends z.ZodType>(
        name: Name,
        schema: S,
        handler: (input: z.output<S>) => Promise<string>,
        // eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- tool() generics are inferred
    ) =>
        tool(
            async (raw: unknown): Promise<string> => {
                const parsed = schema.safeParse(raw);
                if (!parsed.success) return validationText(parsed.error);
                try {
                    return await handler(parsed.data);
                } catch (error) {
                    return errorText(error, name, ctx, logger);
                }
            },
            {
                name,
                description: DESCRIPTIONS[name],
                schema: toJsonSchema(Schemas[name]),
            },
        );

    const base = {
        import_file: make('import_file', Schemas.import_file, async ({ fileId }) =>
            json(await deps.importFile.execute({ ctx, fileId })),
        ),
        list_workspace: make('list_workspace', Schemas.list_workspace, async () =>
            json({ files: await deps.files.list({ ctx }) }),
        ),
        read_text: make('read_text', Schemas.read_text, async (i) =>
            json(await deps.files.readText({ ctx, ...i })),
        ),
        write_text: make('write_text', Schemas.write_text, async (i) =>
            json(await deps.files.writeText({ ctx, ...i })),
        ),
        delete_file: make('delete_file', Schemas.delete_file, async ({ name }) => {
            await deps.files.delete({ ctx, name });
            return json({ deleted: name });
        }),
        rename_file: make('rename_file', Schemas.rename_file, async (i) =>
            json(await deps.files.rename({ ctx, ...i })),
        ),
        xlsx_inspect: make('xlsx_inspect', Schemas.xlsx_inspect, async (i) =>
            json(await deps.xlsx.inspect({ ctx, ...i })),
        ),
        xlsx_read: make('xlsx_read', Schemas.xlsx_read, async (i) =>
            json(await deps.xlsx.read({ ctx, ...i })),
        ),
        xlsx_create: make('xlsx_create', Schemas.xlsx_create, async ({ name, sheets }) =>
            json(
                await deps.xlsx.create({
                    ctx,
                    name,
                    sheets: sheets.map((s) => SheetSpec.of(s)),
                }),
            ),
        ),
        xlsx_write: make('xlsx_write', Schemas.xlsx_write, async (i) =>
            json(await deps.xlsx.write({ ctx, ...i })),
        ),
        xlsx_sheet_add: make('xlsx_sheet_add', Schemas.xlsx_sheet_add, async ({ name, sheet }) =>
            json(await deps.xlsx.addSheet({ ctx, name, sheet: SheetSpec.of(sheet) })),
        ),
        xlsx_sheet_remove: make('xlsx_sheet_remove', Schemas.xlsx_sheet_remove, async (i) =>
            json(await deps.xlsx.removeSheet({ ctx, ...i })),
        ),
        docx_read: make('docx_read', Schemas.docx_read, async (i) =>
            json(await deps.docx.read({ ctx, ...i })),
        ),
        docx_create: make('docx_create', Schemas.docx_create, async (i) =>
            json(await deps.docx.create({ ctx, ...i })),
        ),
        publish_file: make('publish_file', Schemas.publish_file, async ({ name }) =>
            json(await deps.publish.execute({ ctx, name })),
        ),
    };

    const viewer = deps.viewImage;
    return {
        ...(viewer === null
            ? {}
            : {
                  view_image: make(
                      'view_image',
                      Schemas.view_image,
                      async ({ fileId, question }) => {
                          const result = await viewer.execute({
                              ctx,
                              fileId,
                              ...(question === undefined ? {} : { question }),
                          });
                          return result.text;
                      },
                  ),
              }),
        ...base,
    };
}
