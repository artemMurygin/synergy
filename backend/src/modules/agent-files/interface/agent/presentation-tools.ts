import { tool } from 'langchain';
import type { PinoLogger } from 'nestjs-pino';
import { z } from 'zod';
import type { AgentRunContext } from '../../../../shared/agent-capability';
import {
    createDocxReadTool,
    createExportPdfTool,
    createFileVerifyTool,
    createImportFileTool,
    createListWorkspaceTool,
    createPptxReadTool,
    createPublishFileTool,
    scriptTools,
    createXlsxReadTool,
    errorText,
    toJsonSchema,
    validationText,
    type FileToolsDeps,
} from './file-tools';

const FILE_NAME = z.string().min(1).max(255);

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
    pptx_edit: z.strictObject({
        name: FILE_NAME,
        operations: z.array(pptxEditOperation).min(1).max(200),
    }),
} as const;

const DESCRIPTIONS: Record<keyof typeof Schemas, string> = {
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

/** Инструменты специалиста по презентациям: правка pptx плюс общие инструменты рабочей папки. */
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
        export_pdf: createExportPdfTool(deps, ctx, logger),
        ...scriptTools(deps, ctx, logger),
    };
}
