import {
    DocumentRendererPort,
    type RenderedDocument,
} from '../../domain/ports/document-renderer.port';
import { DesignAssessment } from '../../domain/verification/design-assessment';
import { OoxmlValidatorPort } from '../../domain/ports/ooxml-validator.port';
import { DocumentReviewPort } from '../../domain/ports/document-review.port';
import { ImageResizerPort, type ImageMetadata } from '../../domain/ports/image-resizer.port';
import {
    PageRasterizerPort,
    type PageAnalysis,
    type RenderedPage,
} from '../../domain/ports/page-rasterizer.port';
import type { DocumentIssue } from '../../domain/verification/document-issue';
import type { OfficeFileKind } from '../../domain/verification/office-file-kind';

/** Рендер-двойник: отдаёт заданный результат или бросает заданную ошибку. */
export class FakeDocumentRenderer extends DocumentRendererPort {
    readonly calls: { fileName: string; kind: OfficeFileKind; workDir: string }[] = [];
    result: RenderedDocument = { pdf: Buffer.from('PDF') };
    error: Error | null = null;

    render(input: {
        file: Buffer;
        fileName: string;
        kind: OfficeFileKind;
        workDir: string;
    }): Promise<RenderedDocument> {
        this.calls.push({ fileName: input.fileName, kind: input.kind, workDir: input.workDir });
        return this.error === null ? Promise.resolve(this.result) : Promise.reject(this.error);
    }
}

/** Растеризатор-двойник: страницы задаются текстами, render возвращает по PNG на страницу. */
export class FakePageRasterizer extends PageRasterizerPort {
    pages: PageAnalysis[] = [];
    analyzeError: Error | null = null;
    renderError: Error | null = null;
    readonly rendered: number[][] = [];

    setTexts(texts: readonly string[], blank: readonly number[] = []): void {
        this.pages = texts.map((text, i) => ({ page: i + 1, text, blank: blank.includes(i + 1) }));
    }

    analyze(): Promise<PageAnalysis[]> {
        if (this.analyzeError !== null) return Promise.reject(this.analyzeError);
        return Promise.resolve(this.pages);
    }

    render(input: { pages: number[] }): Promise<RenderedPage[]> {
        this.rendered.push(input.pages);
        if (this.renderError !== null) return Promise.reject(this.renderError);
        return Promise.resolve(
            input.pages.map((page) => ({
                page,
                png: Buffer.from(`PNG${String(page)}`),
                text: '',
                blank: false,
            })),
        );
    }

    pageCount(): Promise<number> {
        return Promise.resolve(this.pages.length);
    }
}

/** Модель-двойник: запоминает вызовы, возвращает заданный ответ или бросает ошибку. */
export class FakeDocumentReview extends DocumentReviewPort {
    readonly calls: { kind: OfficeFileKind; pages: number[] }[] = [];
    readonly rubrics: string[] = [];
    issues: DocumentIssue[] = [];
    design: DesignAssessment = DesignAssessment.of({
        scores: {
            hierarchy: 5,
            readability: 5,
            spacing: 5,
            consistency: 5,
            expressiveness: 5,
            fitness: 5,
        },
        recommendations: [],
    });
    error: Error | null = null;

    review(input: {
        kind: OfficeFileKind;
        images: { page: number; jpeg: Buffer }[];
        rubric: string;
    }): Promise<{ defects: DocumentIssue[]; design: DesignAssessment }> {
        this.calls.push({ kind: input.kind, pages: input.images.map((i) => i.page) });
        this.rubrics.push(input.rubric);
        if (this.error !== null) return Promise.reject(this.error);
        return Promise.resolve({ defects: this.issues, design: this.design });
    }
}

/** Уменьшитель-двойник: запоминает максимальную сторону, возвращает вход как есть. */
export class FakeImageResizer extends ImageResizerPort {
    readonly sides: number[] = [];
    error: Error | null = null;

    toJpeg(data: Buffer, maxSidePx: number): Promise<Buffer> {
        if (this.error !== null) return Promise.reject(this.error);
        this.sides.push(maxSidePx);
        return Promise.resolve(data);
    }

    metadata(): Promise<ImageMetadata> {
        return Promise.resolve({ format: 'png', widthPx: 100, heightPx: 100 });
    }
}

/** Проверка структуры: возвращает заданные дефекты, запоминает вызовы. */
export class FakeOoxmlValidator extends OoxmlValidatorPort {
    readonly calls: OfficeFileKind[] = [];
    issues: DocumentIssue[] = [];
    error: Error | null = null;

    validate(input: { file: Buffer; kind: OfficeFileKind }): Promise<DocumentIssue[]> {
        this.calls.push(input.kind);
        return this.error === null ? Promise.resolve(this.issues) : Promise.reject(this.error);
    }
}
