import { describe, expect, it } from 'vitest';
import { InvalidRemoteSpecError } from '../../../domain/errors';
import {
    MAX_SLIDE_BODY_PARAGRAPHS,
    MAX_SLIDE_OPERATIONS,
    MAX_SLIDE_TITLE_LENGTH,
    SlideOperation,
    SlideOperations,
    SlideSpec,
} from '../../../domain/google/slide-operations';

const box = { x: 0.1, y: 0.1, width: 0.5, height: 0.5 };
const badSpec = (input: unknown) => () => SlideSpec.of(input);
const badOp = (input: unknown) => () => SlideOperation.of(input);

describe('SlideSpec', () => {
    it('принимает макеты из набора', () => {
        for (const layout of [
            'TITLE',
            'TITLE_AND_BODY',
            'SECTION_HEADER',
            'TITLE_AND_TWO_COLUMNS',
            'BIG_NUMBER',
            'TITLE_ONLY',
            'BLANK',
        ])
            expect(SlideSpec.of({ layout, title: 'T' }).layout).toBe(layout);
    });

    it('принимает макет шаблона по имени', () => {
        expect(SlideSpec.of({ layout: { templateLayout: 'Обложка' } }).layout).toEqual({
            templateLayout: 'Обложка',
        });
        expect(badSpec({ layout: { templateLayout: '' } })).toThrow(InvalidRemoteSpecError);
    });

    it('отклоняет неизвестный макет', () => {
        expect(badSpec({ layout: 'FANCY' })).toThrow(InvalidRemoteSpecError);
        expect(badSpec({})).toThrow(InvalidRemoteSpecError);
    });

    it('заголовок до 200 символов', () => {
        expect(() =>
            SlideSpec.of({ layout: 'TITLE', title: 'x'.repeat(MAX_SLIDE_TITLE_LENGTH) }),
        ).not.toThrow();
        expect(badSpec({ layout: 'TITLE', title: 'x'.repeat(MAX_SLIDE_TITLE_LENGTH + 1) })).toThrow(
            InvalidRemoteSpecError,
        );
    });

    it('тело до 40 абзацев', () => {
        const para = (n: number): string[] => Array.from({ length: n }, () => 'p');
        expect(() =>
            SlideSpec.of({ layout: 'TITLE_AND_BODY', body: para(MAX_SLIDE_BODY_PARAGRAPHS) }),
        ).not.toThrow();
        expect(
            badSpec({ layout: 'TITLE_AND_BODY', body: para(MAX_SLIDE_BODY_PARAGRAPHS + 1) }),
        ).toThrow(InvalidRemoteSpecError);
    });

    it('элементы: textBox, image, sheetsChart с нормализованным box', () => {
        const spec = SlideSpec.of({
            layout: 'BLANK',
            elements: [
                { type: 'textBox', text: 'hi', box },
                { type: 'image', fileName: 'logo.png', box },
                { type: 'sheetsChart', fileId: 'abc_DEF-1', chartId: 42, box },
            ],
        });
        expect(spec.elements).toHaveLength(3);
        expect(spec.elements[1]).toMatchObject({ type: 'image', fileName: { value: 'logo.png' } });
    });

    it('элементы: плохие данные отклоняются', () => {
        const el = (e: unknown): (() => unknown) => badSpec({ layout: 'BLANK', elements: [e] });
        expect(el({ type: 'image', fileName: '../x.png', box })).toThrow();
        expect(el({ type: 'sheetsChart', fileId: 'a b', chartId: 1, box })).toThrow();
        expect(el({ type: 'sheetsChart', fileId: 'abc', chartId: 1.5, box })).toThrow(
            InvalidRemoteSpecError,
        );
        expect(el({ type: 'textBox', text: 'x', box: { ...box, x: 0.9 } })).toThrow(
            InvalidRemoteSpecError,
        );
        expect(el({ type: 'textBox', text: 'x', box: { ...box, x: '0.1' } })).toThrow(
            InvalidRemoteSpecError,
        );
        expect(el({ type: 'video', box })).toThrow(InvalidRemoteSpecError);
    });
});

describe('SlideOperation', () => {
    const slide = { layout: 'TITLE', title: 'T' };

    it('insertSlide / replaceSlide', () => {
        expect(SlideOperation.of({ type: 'insertSlide', position: 1, slide })).toMatchObject({
            type: 'insertSlide',
            position: 1,
        });
        expect(SlideOperation.of({ type: 'replaceSlide', slideNumber: 3, slide }).type).toBe(
            'replaceSlide',
        );
    });

    it('deleteSlide / moveSlide', () => {
        expect(SlideOperation.of({ type: 'deleteSlide', slideNumber: 2 }).type).toBe('deleteSlide');
        expect(SlideOperation.of({ type: 'moveSlide', from: 1, to: 4 })).toMatchObject({ to: 4 });
    });

    it('replaceText', () => {
        expect(SlideOperation.of({ type: 'replaceText', find: 'a', replace: 'b' })).toMatchObject({
            find: 'a',
            matchCase: false,
        });
        expect(badOp({ type: 'replaceText', find: '', replace: 'b' })).toThrow(
            InvalidRemoteSpecError,
        );
    });

    it('номера слайдов >= 1 и целые', () => {
        expect(badOp({ type: 'deleteSlide', slideNumber: 0 })).toThrow(InvalidRemoteSpecError);
        expect(badOp({ type: 'deleteSlide', slideNumber: 1.5 })).toThrow(InvalidRemoteSpecError);
        expect(badOp({ type: 'insertSlide', position: 0, slide })).toThrow(InvalidRemoteSpecError);
        expect(badOp({ type: 'moveSlide', from: 1, to: 0 })).toThrow(InvalidRemoteSpecError);
        expect(badOp({ type: 'replaceSlide', slideNumber: -1, slide })).toThrow(
            InvalidRemoteSpecError,
        );
    });

    it('неизвестная операция', () => {
        expect(badOp({ type: 'explode' })).toThrow(InvalidRemoteSpecError);
    });
});

describe('SlideOperations.batch', () => {
    const op = { type: 'deleteSlide', slideNumber: 1 };
    it('до 50 операций', () => {
        expect(
            SlideOperations.batch(Array.from({ length: MAX_SLIDE_OPERATIONS }, () => op)),
        ).toHaveLength(50);
        expect(() =>
            SlideOperations.batch(Array.from({ length: MAX_SLIDE_OPERATIONS + 1 }, () => op)),
        ).toThrow(InvalidRemoteSpecError);
    });
});
