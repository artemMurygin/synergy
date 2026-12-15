import { tool } from 'langchain';
import type { PinoLogger } from 'nestjs-pino';
import { z } from 'zod';
import type { AgentRunContext } from '../../../../shared/agent-capability';
import { SLIDE_TEMPLATES } from '../../domain/presentation/slide-template';
import {
    createDocxReadTool,
    createFileVerifyTool,
    createImportFileTool,
    createListWorkspaceTool,
    createPptxReadTool,
    createPublishFileTool,
    createXlsxReadTool,
    errorText,
    toJsonSchema,
    validationText,
    type FileToolsDeps,
} from './file-tools';

const FILE_NAME = z.string().min(1).max(255);

const area = z.strictObject({
    col: z.number().int().min(1).max(12),
    row: z.number().int().min(1).max(6),
    colSpan: z.number().int().min(1).max(12),
    rowSpan: z.number().int().min(1).max(6),
});
const series = z.strictObject({ name: z.string(), values: z.array(z.number()) });

/** Элемент слайда: форма совпадает с `SlideElementInput`; цветов и шрифтов агент не задаёт. */
const slideElement = z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('heading'), text: z.string(), area: area.optional() }),
    z.strictObject({
        kind: z.literal('text'),
        paragraphs: z.array(z.string()),
        area: area.optional(),
    }),
    z.strictObject({
        kind: z.literal('list'),
        items: z.array(z.string()),
        ordered: z.boolean().optional(),
        area: area.optional(),
    }),
    z.strictObject({
        kind: z.literal('table'),
        header: z.array(z.string()),
        rows: z.array(z.array(z.string())),
        area: area.optional(),
    }),
    z.strictObject({
        kind: z.literal('chart'),
        type: z.enum(['bar', 'line', 'pie']),
        categories: z.array(z.string()),
        series: z.array(series),
        area: area.optional(),
    }),
    z.strictObject({
        kind: z.literal('metric'),
        value: z.string(),
        label: z.string(),
        area: area.optional(),
    }),
    z.strictObject({
        kind: z.literal('image'),
        fileName: FILE_NAME,
        caption: z.string().optional(),
        area: area.optional(),
    }),
]);

const slide = z.strictObject({
    template: z.enum(SLIDE_TEMPLATES).optional(),
    elements: z.array(slideElement).min(1).max(20),
    notes: z.string().optional(),
});

const index = z.number().int().min(1);

const pptxEditOperation = z.discriminatedUnion('type', [
    z.strictObject({
        type: z.literal('set_shape_text'),
        slide: index,
        shape: z.number().int().min(0),
        paragraphs: z.array(z.string()).min(1),
    }),
    z.strictObject({
        type: z.literal('set_table_cell'),
        slide: index,
        table: z.number().int().min(0),
        row: index,
        column: index,
        text: z.string(),
    }),
    z.strictObject({
        type: z.literal('replace_text'),
        find: z.string(),
        replace: z.string(),
        slide: index.optional(),
    }),
    z.strictObject({ type: z.literal('delete_slide'), slide: index }),
    z.strictObject({
        type: z.literal('duplicate_slide'),
        slide: index,
        after: z.number().int().min(0).optional(),
    }),
    z.strictObject({ type: z.literal('move_slide'), slide: index, to: index }),
]);

const Schemas = {
    pptx_create: z.strictObject({ name: FILE_NAME, slides: z.array(slide).min(1).max(100) }),
    pptx_edit: z.strictObject({
        name: FILE_NAME,
        operations: z.array(pptxEditOperation).min(1).max(200),
    }),
} as const;

const DESCRIPTIONS: Record<keyof typeof Schemas, string> = {
    pptx_create:
        'Собирает новую презентацию pptx (16:9, сетка 12 колонок x 6 строк, нумерация с 1). Вход: name (*.pptx), slides: [{template?, elements, notes?}]. ' +
        'Шаблоны: title, section, content, table, image, chart, two-columns, comparison, metrics; без шаблона у каждого элемента задай area {col, row, colSpan, rowSpan}. ' +
        'Элементы: heading {text}, text {paragraphs}, list {items, ordered?}, table {header, rows}, chart {type: bar|line|pie, categories, series: [{name, values}]}, metric {value, label}, image {fileName, caption?}. ' +
        'Цвета и шрифты задаёт тема, не ты. Ошибка раскладки называет слайд и элемент. Возвращает name, slides, sizeBytes.',
    pptx_edit:
        'Точечная правка pptx на месте с сохранением оформления; слайды, фигуры и таблицы из pptx_read. Вход: name, operations (пачка атомарна: при ошибке файл не меняется, ошибка называет номер операции): ' +
        'set_shape_text {slide, shape, paragraphs}, set_table_cell {slide, table, row, column, text}, replace_text {find, replace, slide?}, delete_slide {slide}, duplicate_slide {slide, after?}, move_slide {slide, to}. ' +
        'Номера слайдов относятся к состоянию после предыдущих операций пачки. Ответ: applied, replacements, warnings.',
};

const json = (value: unknown): string => JSON.stringify(value);

type ToolName = keyof typeof Schemas;

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- tool() generics are inferred per tool
function make<S extends z.ZodType>(
    name: ToolName,
    schema: S,
    handler: (input: z.output<S>) => Promise<string>,
    ctx: AgentRunContext,
    logger?: PinoLogger,
) {
    return tool(
        async (raw: unknown): Promise<string> => {
            const parsed = schema.safeParse(raw);
            if (!parsed.success) return validationText(parsed.error);
            try {
                return await handler(parsed.data);
            } catch (error) {
                return errorText(error, name, ctx, logger);
            }
        },
        { name, description: DESCRIPTIONS[name], schema: toJsonSchema(Schemas[name]) },
    );
}

/** Инструменты специалиста по презентациям: сборка и правка pptx плюс общие инструменты рабочей папки. */
// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- tool() generics are inferred per tool
export function createPresentationTools(
    deps: FileToolsDeps,
    ctx: AgentRunContext,
    logger?: PinoLogger,
) {
    return {
        import_file: createImportFileTool(deps, ctx, logger),
        list_workspace: createListWorkspaceTool(deps, ctx, logger),
        xlsx_read: createXlsxReadTool(deps, ctx, logger),
        docx_read: createDocxReadTool(deps, ctx, logger),
        pptx_read: createPptxReadTool(deps, ctx, logger),
        pptx_create: make(
            'pptx_create',
            Schemas.pptx_create,
            async ({ name, slides }) => json(await deps.presentation.create(ctx, { name, slides })),
            ctx,
            logger,
        ),
        pptx_edit: make(
            'pptx_edit',
            Schemas.pptx_edit,
            async ({ name, operations }) =>
                json(await deps.presentation.edit(ctx, { name, operations })),
            ctx,
            logger,
        ),
        file_verify: createFileVerifyTool(deps, ctx, logger),
        publish_file: createPublishFileTool(deps, ctx, logger),
    };
}
