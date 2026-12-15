import { describe, expect, it, vi, type Mock } from 'vitest';
import { AgentRunContext } from '../../../../../shared/agent-capability';
import { EditOperationError, PresentationLayoutError } from '../../../domain/errors';
import type { FileToolsDeps } from '../../../interface/agent/file-tools';
import { createPresentationTools } from '../../../interface/agent/presentation-tools';

const ctx = AgentRunContext.create({ userId: 'owner-1', threadId: 't-1' });

function build(): {
    deps: Record<string, Record<string, Mock>>;
    tools: ReturnType<typeof createPresentationTools>;
} {
    const deps = {
        importFile: { execute: vi.fn().mockResolvedValue({ name: 'a.pptx', sizeBytes: 1 }) },
        files: { list: vi.fn().mockResolvedValue([]) },
        xlsx: { read: vi.fn().mockResolvedValue({ rows: [] }) },
        docx: { read: vi.fn().mockResolvedValue({ blocks: [] }) },
        presentation: {
            create: vi.fn().mockResolvedValue({ name: 'p.pptx', slides: 1, sizeBytes: 100 }),
            read: vi.fn().mockResolvedValue({ slides: [] }),
            edit: vi.fn().mockResolvedValue({ applied: 1, replacements: 0, warnings: [] }),
        },
        verify: { execute: vi.fn().mockResolvedValue('Файл принят') },
        publish: { execute: vi.fn().mockResolvedValue({ fileId: 'f1' }) },
    };
    return {
        deps: deps,
        tools: createPresentationTools(deps as unknown as FileToolsDeps, ctx),
    };
}

const slides = [
    {
        template: 'content',
        elements: [
            { kind: 'heading', text: 'Итоги' },
            { kind: 'list', items: ['а', 'б'], area: { col: 1, row: 2, colSpan: 12, rowSpan: 5 } },
        ],
        notes: 'заметка',
    },
];

describe('createPresentationTools', () => {
    it('регистрирует инструменты презентаций и общие, без сборки xlsx/docx', () => {
        const names = Object.keys(build().tools).sort();
        expect(names).toEqual(
            [
                'docx_read',
                'file_verify',
                'import_file',
                'list_workspace',
                'pptx_create',
                'pptx_edit',
                'pptx_read',
                'publish_file',
                'xlsx_read',
            ].sort(),
        );
    });

    it('pptx_create передаёт слайды в use case', async () => {
        const { deps, tools } = build();
        const out = await tools.pptx_create.invoke({ name: 'p.pptx', slides });
        expect(JSON.parse(out)).toEqual({ name: 'p.pptx', slides: 1, sizeBytes: 100 });
        expect(deps.presentation.create).toHaveBeenCalledWith(ctx, { name: 'p.pptx', slides });
    });

    it('pptx_create: неизвестный вид элемента и лишнее поле отклоняются текстом', async () => {
        const { deps, tools } = build();
        const out = await tools.pptx_create.invoke({
            name: 'p.pptx',
            slides: [{ elements: [{ kind: 'video', url: 'x' }] }],
        });
        expect(out).toMatch(/Ошибка входных данных/);
        const out2 = await tools.pptx_create.invoke({ name: 'p.pptx', slides, color: 'red' });
        expect(out2).toContain('color');
        expect(deps.presentation.create).not.toHaveBeenCalled();
    });

    it('pptx_create: агент не задаёт цвета и шрифты', async () => {
        const { deps, tools } = build();
        const out = await tools.pptx_create.invoke({
            name: 'p.pptx',
            slides: [{ elements: [{ kind: 'heading', text: 'x', color: 'FF0000' }] }],
        });
        expect(out).toContain('color');
        expect(deps.presentation.create).not.toHaveBeenCalled();
    });

    it('pptx_create: ошибка раскладки уходит текстом с номерами слайда и элемента', async () => {
        const { deps, tools } = build();
        deps.presentation.create.mockRejectedValue(
            new PresentationLayoutError(
                'слайд 2, элемент 3: текст не помещается; сократите текст или увеличьте область',
            ),
        );
        const out = await tools.pptx_create.invoke({ name: 'p.pptx', slides });
        expect(out).toContain('слайд 2, элемент 3');
        expect(out).toContain('не помещается');
    });

    it('pptx_read передаёт fromSlide только когда он задан', async () => {
        const { deps, tools } = build();
        await tools.pptx_read.invoke({ name: 'p.pptx', fromSlide: 4 });
        expect(deps.presentation.read).toHaveBeenCalledWith(ctx, { name: 'p.pptx', fromSlide: 4 });
        await tools.pptx_read.invoke({ name: 'p.pptx' });
        expect(deps.presentation.read).toHaveBeenLastCalledWith(ctx, { name: 'p.pptx' });
    });

    it('pptx_edit передаёт пачку операций и возвращает итог', async () => {
        const { deps, tools } = build();
        const operations = [
            { type: 'set_shape_text', slide: 1, shape: 2, paragraphs: ['Новый'] },
            { type: 'set_table_cell', slide: 2, table: 0, row: 1, column: 1, text: '5' },
            { type: 'replace_text', find: 'a', replace: 'b' },
            { type: 'delete_slide', slide: 3 },
            { type: 'duplicate_slide', slide: 1, after: 2 },
            { type: 'move_slide', slide: 1, to: 2 },
        ];
        const out = await tools.pptx_edit.invoke({ name: 'p.pptx', operations });
        expect(JSON.parse(out)).toEqual({ applied: 1, replacements: 0, warnings: [] });
        expect(deps.presentation.edit).toHaveBeenCalledWith(ctx, { name: 'p.pptx', operations });
    });

    it('pptx_edit: неизвестная операция отклоняется, ошибка операции несёт номер', async () => {
        const { deps, tools } = build();
        const bad = await tools.pptx_edit.invoke({
            name: 'p.pptx',
            operations: [{ type: 'explode', slide: 1 }],
        });
        expect(bad).toMatch(/Ошибка входных данных/);
        expect(deps.presentation.edit).not.toHaveBeenCalled();

        deps.presentation.edit.mockRejectedValue(new EditOperationError(3, 'слайда 9 нет'));
        const out = await tools.pptx_edit.invoke({
            name: 'p.pptx',
            operations: [{ type: 'delete_slide', slide: 9 }],
        });
        expect(out).toContain('операция 3');
        expect(out).toContain('слайда 9 нет');
    });

    it('общие инструменты работают через те же use cases', async () => {
        const { deps, tools } = build();
        expect(await tools.file_verify.invoke({ name: 'p.pptx' })).toBe('Файл принят');
        expect(deps.verify.execute).toHaveBeenCalledWith(ctx, 'p.pptx');
        await tools.publish_file.invoke({ name: 'p.pptx' });
        expect(deps.publish.execute).toHaveBeenCalledWith({ ctx, name: 'p.pptx' });
        await tools.list_workspace.invoke({});
        expect(deps.files.list).toHaveBeenCalledWith({ ctx });
        await tools.import_file.invoke({ fileId: 'f1' });
        expect(deps.importFile.execute).toHaveBeenCalledWith({ ctx, fileId: 'f1' });
    });
});
