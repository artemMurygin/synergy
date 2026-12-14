import { tool } from 'langchain';
import type { PinoLogger } from 'nestjs-pino';
import { z } from 'zod';
import { type AgentRunContext, ToolResponseBudget } from '../../../../shared/agent-capability';
import type { GoogleDocsUseCases } from '../../application/google/google-docs.use-cases';
import type { GoogleFilesUseCases } from '../../application/google/google-files.use-cases';
import type { GoogleSheetsUseCases } from '../../application/google/google-sheets.use-cases';
import type { GoogleSlidesUseCases } from '../../application/google/google-slides.use-cases';
import type { DeliverGoogleFileUseCase } from '../../application/google/deliver-google-file.use-case';
import type { VerifyGoogleFileUseCase } from '../../application/google/verify-google-file.use-case';
import { RemoteDocumentError, WorkspaceError } from '../../domain/errors';
import type { GoogleFile } from '../../domain/google/google-file';
import {
    SlideOperations,
    SlideSpec,
    MAX_SLIDE_OPERATIONS,
} from '../../domain/google/slide-operations';
import {
    MAX_SPREADSHEET_OPERATIONS,
    SpreadsheetOperations,
} from '../../domain/google/spreadsheet-operations';
import { toJsonSchema, validationText } from './file-tools';

/** Зависимости инструментов Google: только use cases. */
export interface GoogleFileToolsDeps {
    readonly files: GoogleFilesUseCases;
    readonly docs: GoogleDocsUseCases;
    readonly sheets: GoogleSheetsUseCases;
    readonly slides: GoogleSlidesUseCases;
    readonly verify: VerifyGoogleFileUseCase;
    readonly deliver: DeliverGoogleFileUseCase;
    /** Предел длины ответа инструмента, символов. */
    readonly responseMaxChars?: number;
}

export const GOOGLE_TOOL_RESPONSE_MAX_CHARS = 20000;

const FILE_ID = z.string().min(1).max(200);
const TITLE = z.string().min(1).max(255);
const KIND = z.enum(['document', 'spreadsheet', 'presentation']);
const FORMAT = z.enum(['docx', 'xlsx', 'pptx', 'pdf']);
const replacement = z.strictObject({
    find: z.string().min(1).max(500),
    replace: z.string(),
    matchCase: z.boolean().optional(),
});
const operation = z.looseObject({ type: z.string() });

const Schemas = {
    gfile_list: z.strictObject({}),
    gfile_import: z.strictObject({ fileId: z.string().min(1) }),
    gtemplates_list: z.strictObject({ kind: KIND.optional() }),
    gdoc_create: z.strictObject({
        title: TITLE,
        html: z.string().optional(),
        templateKey: z.string().min(1).max(100).optional(),
        replacements: z.array(replacement).max(100).optional(),
    }),
    gdoc_read: z.strictObject({ fileId: FILE_ID, offset: z.number().int().min(0).optional() }),
    gdoc_rewrite: z.strictObject({ fileId: FILE_ID, html: z.string() }),
    gdoc_replace: z.strictObject({
        fileId: FILE_ID,
        replacements: z.array(replacement).min(1).max(100),
    }),
    gsheet_create: z.strictObject({
        title: TITLE,
        templateKey: z.string().min(1).max(100).optional(),
        operations: z.array(operation).max(MAX_SPREADSHEET_OPERATIONS),
    }),
    gsheet_read: z.strictObject({ fileId: FILE_ID, range: z.string().min(1).max(100) }),
    gsheet_apply: z.strictObject({
        fileId: FILE_ID,
        operations: z.array(operation).min(1).max(MAX_SPREADSHEET_OPERATIONS),
    }),
    gslides_create: z.strictObject({
        title: TITLE,
        templateKey: z.string().min(1).max(100).optional(),
        slides: z.array(z.looseObject({})).min(1).max(MAX_SLIDE_OPERATIONS),
    }),
    gslides_read: z.strictObject({ fileId: FILE_ID }),
    gslides_apply: z.strictObject({
        fileId: FILE_ID,
        operations: z.array(operation).min(1).max(MAX_SLIDE_OPERATIONS),
    }),
    gfile_verify: z.strictObject({ fileId: FILE_ID }),
    gfile_deliver: z.strictObject({
        fileId: FILE_ID,
        formats: z.array(FORMAT).max(4).optional(),
        link: z.boolean().optional(),
    }),
} as const;

type Name = keyof typeof Schemas;

const SHEET_OPS =
    'writeRange{sheet,range,values}, formatRange, conditionalFormat, addSheet{name}, removeSheet{name}, renameSheet{name,newName}, freeze, columnWidth, addChart';
const SLIDE_SPEC =
    'слайд {layout: TITLE|TITLE_AND_BODY|SECTION_HEADER|TITLE_AND_TWO_COLUMNS|BIG_NUMBER|TITLE_ONLY|BLANK или {templateLayout}, title?, body?: string[], elements?: [textBox|image|sheetsChart с box {x,y,width,height} в долях 0..1]}';

const DESCRIPTIONS: Record<Name, string> = {
    gfile_list: 'Список Google-файлов этого чата: fileId, вид, название.',
    gfile_import:
        'Импортирует вложение пользователя (docx, xlsx, pptx) в Google-файл этого чата. Вход: fileId вложения. Возвращает fileId Google-файла.',
    gtemplates_list:
        'Шаблоны оформления: key, вид, название и назначение (purpose). Вход: kind (необязателен).',
    gdoc_create:
        'Создаёт Google-документ: либо html (до 1 МБ, картинки только data: URI), либо templateKey (+ replacements для {{ключей}}). Вход: title, html | templateKey, replacements?.',
    gdoc_read:
        'Читает текст Google-документа этого чата частями. Вход: fileId, offset?. Ответ: text и nextOffset, если текст не закончился.',
    gdoc_rewrite: 'Полностью заменяет содержимое документа этого чата. Вход: fileId, html.',
    gdoc_replace:
        'Точечная замена текста в документе этого чата. Вход: fileId, replacements [{find, replace, matchCase?}].',
    gsheet_create: `Создаёт Google-таблицу (пустую или из шаблона) и применяет операции. Вход: title, templateKey?, operations. Операции: ${SHEET_OPS}. Строка всегда остаётся текстом; формула только {formula: "=..."}.`,
    gsheet_read:
        'Читает диапазон листа таблицы этого чата. Вход: fileId, range (A1, например A1:D20). Ответ: rows и nextRange, если ответ усечён.',
    gsheet_apply: `Применяет пачку операций к таблице этого чата. Вход: fileId, operations (до ${String(MAX_SPREADSHEET_OPERATIONS)}): ${SHEET_OPS}.`,
    gslides_create: `Создаёт презентацию (пустую или из шаблона). Вход: title, templateKey?, slides (до ${String(MAX_SLIDE_OPERATIONS)}): ${SLIDE_SPEC}.`,
    gslides_read:
        'Читает презентацию этого чата: номер, макет и текст каждого слайда. Вход: fileId.',
    gslides_apply: `Правит презентацию этого чата. Вход: fileId, operations (до ${String(MAX_SLIDE_OPERATIONS)}): insertSlide{position,slide}, replaceSlide{slideNumber,slide}, deleteSlide{slideNumber}, moveSlide{from,to}, replaceText{find,replace,matchCase?,slideNumber?}. Ответ: changedSlideNumbers.`,
    gfile_verify:
        'Проверяет файл этого чата: формулы с ошибками, маркеры {{...}}, пустые страницы и внешний вид. Вход: fileId. Возвращает отчёт текстом. После правки файл нужно проверить заново.',
    gfile_deliver:
        'Выдаёт проверенный файл пользователю: доступ редактора по его почте и вложения. Вход: fileId, formats? (docx, xlsx, pptx, pdf), link? (по умолчанию true; false — только файл). Возвращает webViewLink, published, remainingIssues, visualSkipped, linkUnavailableReason, exportNote.',
};

const brief = (
    file: GoogleFile,
): { fileId: string; kind: string; title: string; version: number } => ({
    fileId: file.id,
    kind: file.kind,
    title: file.title,
    version: file.version,
});

/** Инструменты Google специалиста по файлам. Пользователь и чат берутся только из ctx. */
// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- tool() generics are inferred per tool
export function createGoogleFileTools(
    deps: GoogleFileToolsDeps,
    ctx: AgentRunContext,
    logger?: PinoLogger,
) {
    const max = deps.responseMaxChars ?? GOOGLE_TOOL_RESPONSE_MAX_CHARS;

    function failure(error: unknown, toolName: string): string {
        if (error instanceof RemoteDocumentError || error instanceof WorkspaceError)
            return `Ошибка: ${error.message}`;
        logger?.error(
            { err: error, tool: toolName, userId: ctx.userId, threadId: ctx.threadId },
            'Google file tool failed',
        );
        return 'Ошибка: не удалось выполнить операцию с Google-файлом, повторите позже';
    }

    const make = <S extends z.ZodType>(
        name: Name,
        schema: S,
        handler: (input: z.output<S>) => Promise<unknown>,
        // eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- tool() generics are inferred
    ) =>
        tool(
            async (raw: unknown): Promise<string> => {
                const parsed = schema.safeParse(raw);
                if (!parsed.success) return validationText(parsed.error);
                try {
                    return ToolResponseBudget.fit(await handler(parsed.data), max);
                } catch (error) {
                    return failure(error, name);
                }
            },
            { name, description: DESCRIPTIONS[name], schema: toJsonSchema(Schemas[name]) },
        );

    return {
        gfile_list: make('gfile_list', Schemas.gfile_list, async () => ({
            files: (await deps.files.list(ctx)).map(brief),
        })),
        gfile_import: make('gfile_import', Schemas.gfile_import, async ({ fileId }) =>
            brief(await deps.files.importAttachment(ctx, fileId)),
        ),
        gtemplates_list: make('gtemplates_list', Schemas.gtemplates_list, ({ kind }) =>
            Promise.resolve({
                templates: deps.files.templates(kind).map((t) => ({
                    key: t.key,
                    kind: t.kind,
                    title: t.title,
                    purpose: t.purpose,
                })),
            }),
        ),
        gdoc_create: make('gdoc_create', Schemas.gdoc_create, async (input) =>
            brief(await deps.docs.create(ctx, input)),
        ),
        gdoc_read: make('gdoc_read', Schemas.gdoc_read, ({ fileId, offset }) =>
            deps.docs.read(ctx, fileId, offset),
        ),
        gdoc_rewrite: make('gdoc_rewrite', Schemas.gdoc_rewrite, async ({ fileId, html }) =>
            brief(await deps.docs.rewrite(ctx, fileId, html)),
        ),
        gdoc_replace: make('gdoc_replace', Schemas.gdoc_replace, ({ fileId, replacements }) =>
            deps.docs.replace(ctx, fileId, replacements),
        ),
        gsheet_create: make('gsheet_create', Schemas.gsheet_create, async (input) =>
            brief(
                await deps.sheets.create(ctx, {
                    title: input.title,
                    ...(input.templateKey === undefined ? {} : { templateKey: input.templateKey }),
                    operations: SpreadsheetOperations.batch(input.operations),
                }),
            ),
        ),
        gsheet_read: make('gsheet_read', Schemas.gsheet_read, ({ fileId, range }) =>
            deps.sheets.read(ctx, fileId, range),
        ),
        gsheet_apply: make('gsheet_apply', Schemas.gsheet_apply, async ({ fileId, operations }) =>
            brief(await deps.sheets.apply(ctx, fileId, SpreadsheetOperations.batch(operations))),
        ),
        gslides_create: make('gslides_create', Schemas.gslides_create, async (input) =>
            brief(
                await deps.slides.create(ctx, {
                    title: input.title,
                    ...(input.templateKey === undefined ? {} : { templateKey: input.templateKey }),
                    slides: input.slides.map((s) => SlideSpec.of(s)),
                }),
            ),
        ),
        gslides_read: make('gslides_read', Schemas.gslides_read, async ({ fileId }) => ({
            slides: await deps.slides.read(ctx, fileId),
        })),
        gslides_apply: make('gslides_apply', Schemas.gslides_apply, ({ fileId, operations }) =>
            deps.slides.apply(ctx, fileId, SlideOperations.batch(operations)),
        ),
        gfile_verify: make('gfile_verify', Schemas.gfile_verify, async ({ fileId }) => ({
            report: await deps.verify.execute(ctx, fileId),
        })),
        gfile_deliver: make('gfile_deliver', Schemas.gfile_deliver, ({ fileId, formats, link }) =>
            deps.deliver.execute(ctx, {
                fileId,
                ...(formats === undefined ? {} : { formats }),
                link: link ?? true,
            }),
        ),
    };
}
