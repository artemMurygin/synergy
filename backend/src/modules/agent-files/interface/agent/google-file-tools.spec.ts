import { describe, expect, it, vi, type Mock } from 'vitest';
import { AgentRunContext } from '../../../../shared/agent-capability';
import {
    ForeignRemoteDocumentError,
    RemoteServiceUnavailableError,
    DocumentVerificationRequiredError,
} from '../../domain/errors';
import { GoogleFile } from '../../domain/google/google-file';
import { RemoteFileId } from '../../domain/google/remote-file-id';
import { createGoogleFileTools, type GoogleFileToolsDeps } from './google-file-tools';

const ctx = AgentRunContext.create({ userId: 'u-1', threadId: 't-1' });

const file = GoogleFile.of({
    id: RemoteFileId.of('f1'),
    kind: 'document',
    title: 'Отчёт',
    binding: null,
    version: 3,
    webViewLink: 'https://docs.google.com/document/d/f1/edit',
});

const EXPECTED = [
    'gfile_list',
    'gfile_import',
    'gtemplates_list',
    'gdoc_create',
    'gdoc_read',
    'gdoc_rewrite',
    'gdoc_replace',
    'gsheet_create',
    'gsheet_read',
    'gsheet_apply',
    'gslides_create',
    'gslides_read',
    'gslides_apply',
    'gfile_verify',
    'gfile_deliver',
];

function build(extra: Record<string, unknown> = {}): {
    deps: Record<string, Record<string, Mock>>;
    tools: ReturnType<typeof createGoogleFileTools>;
} {
    const deps = {
        files: {
            list: vi.fn().mockResolvedValue([file]),
            importAttachment: vi.fn().mockResolvedValue(file),
            templates: vi.fn().mockReturnValue([]),
        },
        docs: {
            create: vi.fn().mockResolvedValue(file),
            rewrite: vi.fn().mockResolvedValue(file),
            replace: vi.fn().mockResolvedValue({ occurrences: 2 }),
            read: vi.fn().mockResolvedValue({ text: 'abc' }),
        },
        sheets: {
            create: vi.fn().mockResolvedValue(file),
            apply: vi.fn().mockResolvedValue(file),
            read: vi.fn().mockResolvedValue({ rows: [['a']] }),
        },
        slides: {
            create: vi.fn().mockResolvedValue(file),
            apply: vi.fn().mockResolvedValue({ changedSlideNumbers: [1] }),
            read: vi.fn().mockResolvedValue([]),
        },
        verify: { execute: vi.fn().mockResolvedValue('Замечаний нет') },
        deliver: {
            execute: vi.fn().mockResolvedValue({
                webViewLink: 'https://docs.google.com/document/d/f1/edit',
                published: ['Отчёт.docx'],
                remainingIssues: [],
                visualSkipped: false,
                visualNote: null,
                linkUnavailableReason: null,
                exportNote: null,
            }),
        },
        ...extra,
    };
    return {
        deps: deps,
        tools: createGoogleFileTools(deps as unknown as GoogleFileToolsDeps, ctx),
    };
}

interface Invokable {
    invoke: (input: unknown) => Promise<string>;
}
const call = (
    tools: ReturnType<typeof createGoogleFileTools>,
    name: string,
    input: unknown,
): Promise<string> => (tools as unknown as Record<string, Invokable>)[name].invoke(input);

describe('createGoogleFileTools', () => {
    it('регистрирует все 15 инструментов', () => {
        expect(Object.keys(build().tools).sort()).toEqual([...EXPECTED].sort());
    });

    it('лишние поля (userId, threadId) отклоняются, use case не вызывается', async () => {
        const { deps, tools } = build();
        const out = await call(tools, 'gdoc_read', { fileId: 'f1', userId: 'evil' });
        expect(out).toMatch(/Ошибка входных данных/);
        expect(out).toContain('userId');
        const out2 = await call(tools, 'gfile_list', { threadId: 'x' });
        expect(out2).toMatch(/Ошибка входных данных/);
        expect(deps.docs.read).not.toHaveBeenCalled();
        expect(deps.files.list).not.toHaveBeenCalled();
    });

    it('передаёт ctx из запуска и возвращает fileId без ссылки до выдачи', async () => {
        const { deps, tools } = build();
        const out = await call(tools, 'gdoc_create', { title: 'Отчёт', html: '<p>x</p>' });
        expect(deps.docs.create).toHaveBeenCalledWith(ctx, { title: 'Отчёт', html: '<p>x</p>' });
        expect(JSON.parse(out)).toMatchObject({ fileId: 'f1', title: 'Отчёт' });
        expect(out).not.toContain('docs.google.com');
    });

    it('доменная ошибка возвращается текстом', async () => {
        const { tools } = build({
            docs: {
                read: vi
                    .fn()
                    .mockRejectedValue(
                        new ForeignRemoteDocumentError('Файл создан не в этом чате'),
                    ),
            },
        });
        const out = await call(tools, 'gdoc_read', { fileId: 'f1' });
        expect(out).toContain('Файл создан не в этом чате');
        expect(out).toMatch(/^Ошибка/);
    });

    it('ошибка Google возвращается текстом, запуск продолжается', async () => {
        const { tools } = build({
            sheets: {
                read: vi
                    .fn()
                    .mockRejectedValue(new RemoteServiceUnavailableError('Google недоступен')),
            },
        });
        const out = await call(tools, 'gsheet_read', { fileId: 'f1', range: 'A1:B2' });
        expect(out).toContain('Google недоступен');
    });

    it('требование проверки возвращается текстом', async () => {
        const { tools } = build({
            deliver: {
                execute: vi
                    .fn()
                    .mockRejectedValue(
                        new DocumentVerificationRequiredError('файл изменён и требует проверки'),
                    ),
            },
        });
        const out = await call(tools, 'gfile_deliver', { fileId: 'f1' });
        expect(out).toContain('требует проверки');
    });

    it('неизвестная ошибка: общий текст без внутренностей', async () => {
        const { tools } = build({
            docs: { read: vi.fn().mockRejectedValue(new Error('secret stack detail')) },
        });
        const out = await call(tools, 'gdoc_read', { fileId: 'f1' });
        expect(out).toMatch(/^Ошибка/);
        expect(out).not.toContain('secret');
    });

    it('некорректная операция таблицы отклоняется доменным разбором', async () => {
        const { deps, tools } = build();
        const out = await call(tools, 'gsheet_apply', {
            fileId: 'f1',
            operations: [{ type: 'unknownOp' }],
        });
        expect(out).toMatch(/Ошибка/);
        expect(deps.sheets.apply).not.toHaveBeenCalled();
    });

    it('операции таблицы и слайдов разбираются и передаются use case', async () => {
        const { deps, tools } = build();
        await call(tools, 'gsheet_apply', {
            fileId: 'f1',
            operations: [{ type: 'addSheet', name: 'Лист2' }],
        });
        expect(deps.sheets.apply).toHaveBeenCalledWith(ctx, 'f1', [
            { type: 'addSheet', name: 'Лист2' },
        ]);
        const out = await call(tools, 'gslides_apply', {
            fileId: 'f1',
            operations: [{ type: 'deleteSlide', slideNumber: 2 }],
        });
        expect(deps.slides.apply).toHaveBeenCalledWith(ctx, 'f1', [
            { type: 'deleteSlide', slideNumber: 2 },
        ]);
        expect(JSON.parse(out)).toEqual({ changedSlideNumbers: [1] });
    });

    it('gfile_deliver: ссылка по умолчанию, формат и link=false передаются', async () => {
        const { deps, tools } = build();
        await call(tools, 'gfile_deliver', { fileId: 'f1' });
        expect(deps.deliver.execute).toHaveBeenLastCalledWith(ctx, { fileId: 'f1', link: true });
        await call(tools, 'gfile_deliver', { fileId: 'f1', formats: ['pdf'], link: false });
        expect(deps.deliver.execute).toHaveBeenLastCalledWith(ctx, {
            fileId: 'f1',
            formats: ['pdf'],
            link: false,
        });
    });

    it('gfile_deliver возвращает ссылку без изменений', async () => {
        const { tools } = build();
        const out = JSON.parse(await call(tools, 'gfile_deliver', { fileId: 'f1' })) as {
            webViewLink: string;
        };
        expect(out.webViewLink).toBe('https://docs.google.com/document/d/f1/edit');
    });

    it('gfile_verify возвращает текст отчёта', async () => {
        const { tools } = build();
        expect(await call(tools, 'gfile_verify', { fileId: 'f1' })).toContain('Замечаний нет');
    });

    it('ответ ограничен бюджетом', async () => {
        const slides = Array.from({ length: 200 }, (_, i) => ({
            number: i + 1,
            objectId: `s${String(i)}`,
            layout: 'TITLE',
            text: 'текст слайда '.repeat(10),
            hasImages: false,
            hasCharts: false,
        }));
        const { tools } = build({ slides: { read: vi.fn().mockResolvedValue(slides) } });
        const limited = createGoogleFileTools(
            {
                ...({} as GoogleFileToolsDeps),
                slides: { read: vi.fn().mockResolvedValue(slides) },
                files: {},
                responseMaxChars: 2000,
            } as unknown as GoogleFileToolsDeps,
            ctx,
        );
        const out = await call(limited, 'gslides_read', { fileId: 'f1' });
        expect(out.length).toBeLessThanOrEqual(2000);
        expect(out).toContain('truncated');
        expect(Object.keys(tools)).toHaveLength(15);
    });
});
