import { ForeignRemoteDocumentError } from '../../domain/errors';
import { DocumentReviewPort } from '../../domain/ports/document-review.port';
import { EmployeeEmailPort } from '../../domain/ports/employee-email.port';
import { GoogleDocsPort } from '../../domain/ports/google-docs.port';
import { GoogleDrivePort } from '../../domain/ports/google-drive.port';
import { GoogleSheetsPort, type SheetValues } from '../../domain/ports/google-sheets.port';
import { GoogleSlidesPort, type SlideSummary } from '../../domain/ports/google-slides.port';
import {
    PageRasterizerPort,
    type PageAnalysis,
    type RenderedPage,
} from '../../domain/ports/page-rasterizer.port';
import { ChatBinding } from '../../domain/google/chat-binding';
import type { DocumentTemplate } from '../../domain/google/document-template';
import { GoogleFile } from '../../domain/google/google-file';
import type { ExportFormat, GoogleFileKind } from '../../domain/google/google-file-kind';
import { RemoteFileId } from '../../domain/google/remote-file-id';
import type { SlideOperation } from '../../domain/google/slide-operations';
import type { SpreadsheetOperation } from '../../domain/google/spreadsheet-operations';
import type { TextReplacement } from '../../domain/google/text-replacement';
import type { DocumentIssue } from '../../domain/verification/document-issue';

export interface StoredGoogleFile {
    id: RemoteFileId;
    kind: GoogleFileKind;
    title: string;
    appProperties: Record<string, string>;
    version: number;
    content: Buffer;
    contentMime: string;
    permissions: { email: string; role: 'writer' }[];
    deleted: boolean;
    temporary: boolean;
    templateKey: string | null;
}

/** In-memory Drive: файлы, `appProperties`, растущая `version`, права и экспорт. */
export class InMemoryGoogleDrive extends GoogleDrivePort {
    readonly files = new Map<string, StoredGoogleFile>();
    /** Содержимое экспорта по ключу `fileId:format`; иначе — содержимое файла. */
    readonly exports = new Map<string, Buffer>();
    /** Если задано, `export` бросает эту ошибку. */
    exportError: Error | null = null;
    /** Если задано, `grantWriter` бросает эту ошибку. */
    grantError: Error | null = null;
    exportCalls: { id: string; format: ExportFormat; sheetGid?: number }[] = [];
    private seq = 0;

    private store(input: {
        title: string;
        kind: GoogleFileKind;
        binding: ChatBinding | null;
        content: Buffer;
        contentMime: string;
        temporary?: boolean;
        templateKey?: string | null;
    }): StoredGoogleFile {
        this.seq += 1;
        const file: StoredGoogleFile = {
            id: RemoteFileId.of(`file-${String(this.seq)}`),
            kind: input.kind,
            title: input.title,
            appProperties: input.binding ? input.binding.toAppProperties() : {},
            version: 1,
            content: input.content,
            contentMime: input.contentMime,
            permissions: [],
            deleted: false,
            temporary: input.temporary ?? false,
            templateKey: input.templateKey ?? null,
        };
        this.files.set(file.id, file);
        return file;
    }

    private require(id: string): StoredGoogleFile {
        const file = this.files.get(id);
        if (!file || file.deleted) throw new Error(`Файл ${id} не найден`);
        return file;
    }

    private snapshot(file: StoredGoogleFile): GoogleFile {
        return GoogleFile.of({
            id: file.id,
            kind: file.kind,
            title: file.title,
            binding: ChatBinding.fromAppProperties(file.appProperties),
            version: file.version,
            webViewLink: `https://docs.google.com/${file.kind}/d/${file.id}/edit`,
        });
    }

    /** Имитация правки содержимого другим портом: версия растёт. */
    touch(id: string): void {
        this.require(id).version += 1;
    }

    // eslint-disable-next-line @typescript-eslint/require-await
    async createFromContent(input: {
        title: string;
        kind: GoogleFileKind;
        content: Buffer;
        contentMime: string;
        binding: ChatBinding;
    }): Promise<GoogleFile> {
        return this.snapshot(this.store(input));
    }

    // eslint-disable-next-line @typescript-eslint/require-await
    async createEmpty(input: {
        title: string;
        kind: GoogleFileKind;
        binding: ChatBinding;
    }): Promise<GoogleFile> {
        return this.snapshot(this.store({ ...input, content: Buffer.alloc(0), contentMime: '' }));
    }

    // eslint-disable-next-line @typescript-eslint/require-await
    async copyTemplate(input: {
        template: DocumentTemplate;
        title: string;
        binding: ChatBinding;
    }): Promise<GoogleFile> {
        return this.snapshot(
            this.store({
                title: input.title,
                kind: input.template.kind,
                binding: input.binding,
                content: Buffer.alloc(0),
                contentMime: '',
                templateKey: input.template.key,
            }),
        );
    }

    // eslint-disable-next-line @typescript-eslint/require-await
    async replaceContent(input: {
        id: RemoteFileId;
        content: Buffer;
        contentMime: string;
    }): Promise<GoogleFile> {
        const file = this.require(input.id);
        file.content = input.content;
        file.contentMime = input.contentMime;
        file.version += 1;
        return this.snapshot(file);
    }

    // eslint-disable-next-line @typescript-eslint/require-await
    async get(id: RemoteFileId): Promise<GoogleFile> {
        return this.snapshot(this.require(id));
    }

    // eslint-disable-next-line @typescript-eslint/require-await
    async listBound(threadId: string): Promise<GoogleFile[]> {
        return [...this.files.values()]
            .filter(
                (f) => !f.deleted && !f.temporary && f.appProperties.synergyThreadId === threadId,
            )
            .map((f) => this.snapshot(f));
    }

    // eslint-disable-next-line @typescript-eslint/require-await
    async export(input: {
        id: RemoteFileId;
        format: ExportFormat;
        sheetGid?: number;
    }): Promise<Buffer> {
        const file = this.require(input.id);
        if (this.exportError) throw this.exportError;
        this.exportCalls.push({ id: input.id, format: input.format, sheetGid: input.sheetGid });
        return this.exports.get(`${input.id}:${input.format}`) ?? file.content;
    }

    // eslint-disable-next-line @typescript-eslint/require-await
    async grantWriter(input: { id: RemoteFileId; email: string }): Promise<void> {
        if (this.grantError) throw this.grantError;
        const file = this.require(input.id);
        if (file.permissions.some((p) => p.email === input.email)) return;
        file.permissions.push({ email: input.email, role: 'writer' });
        // Drive поднимает version и при смене прав.
        this.touch(input.id);
    }

    // eslint-disable-next-line @typescript-eslint/require-await
    async uploadTemporaryImage(input: {
        name: string;
        content: Buffer;
        mime: string;
    }): Promise<{ id: RemoteFileId; url: string }> {
        const file = this.store({
            title: input.name,
            kind: 'document',
            binding: null,
            content: input.content,
            contentMime: input.mime,
            temporary: true,
        });
        return { id: file.id, url: `https://drive.test/image/${file.id}` };
    }

    // eslint-disable-next-line @typescript-eslint/require-await
    async deleteFile(id: RemoteFileId): Promise<void> {
        const file = this.require(id);
        if (!file.temporary)
            throw new ForeignRemoteDocumentError('Удалять можно только временные файлы');
        file.deleted = true;
    }
}

/** Docs-двойник: замены считаются по тексту, хранящемуся в двойнике; правка повышает версию. */
export class InMemoryGoogleDocs extends GoogleDocsPort {
    readonly texts = new Map<string, string>();
    constructor(private readonly drive: InMemoryGoogleDrive) {
        super();
    }

    // eslint-disable-next-line @typescript-eslint/require-await
    async replaceAll(input: {
        id: RemoteFileId;
        replacements: TextReplacement[];
    }): Promise<{ occurrences: number }> {
        let text = this.texts.get(input.id) ?? '';
        let occurrences = 0;
        for (const r of input.replacements) {
            const flags = r.matchCase ? 'g' : 'gi';
            const re = new RegExp(r.find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), flags);
            text = text.replace(re, () => {
                occurrences += 1;
                return r.replace;
            });
        }
        this.texts.set(input.id, text);
        if (occurrences > 0) this.drive.touch(input.id);
        return { occurrences };
    }

    // eslint-disable-next-line @typescript-eslint/require-await
    async readText(input: {
        id: RemoteFileId;
        offset: number;
        limit: number;
    }): Promise<{ text: string; nextOffset?: number }> {
        const full = this.texts.get(input.id) ?? '';
        const end = input.offset + input.limit;
        return end < full.length
            ? { text: full.slice(input.offset, end), nextOffset: end }
            : { text: full.slice(input.offset) };
    }
}

/** Sheets-двойник: хранит применённые операции и значения листов. */
export class InMemoryGoogleSheets extends GoogleSheetsPort {
    readonly applied: { id: string; operations: SpreadsheetOperation[] }[] = [];
    readonly values = new Map<string, SheetValues[]>();
    constructor(private readonly drive: InMemoryGoogleDrive) {
        super();
    }

    // eslint-disable-next-line @typescript-eslint/require-await
    async apply(input: { id: RemoteFileId; operations: SpreadsheetOperation[] }): Promise<void> {
        this.applied.push({ id: input.id, operations: input.operations });
        this.drive.touch(input.id);
    }

    // eslint-disable-next-line @typescript-eslint/require-await
    async readRange(input: {
        id: RemoteFileId;
        range: string;
    }): Promise<{ rows: string[][]; nextRange?: string }> {
        const sheets = this.values.get(input.id) ?? [];
        return { rows: sheets[0]?.rows ?? [] };
    }

    // eslint-disable-next-line @typescript-eslint/require-await
    async readAllValues(id: RemoteFileId): Promise<SheetValues[]> {
        return this.values.get(id) ?? [];
    }
}

/** Slides-двойник: слайды, операции, миниатюры-заглушки. */
export class InMemoryGoogleSlides extends GoogleSlidesPort {
    readonly slides = new Map<string, SlideSummary[]>();
    readonly applied: { id: string; operations: SlideOperation[]; images: Map<string, string> }[] =
        [];
    changedSlideIds: string[] = [];
    thumbnailPng: Buffer = Buffer.from('png');
    thumbnailCalls: { id: string; slideObjectId: string }[] = [];
    constructor(private readonly drive: InMemoryGoogleDrive) {
        super();
    }

    // eslint-disable-next-line @typescript-eslint/require-await
    async apply(input: {
        id: RemoteFileId;
        operations: SlideOperation[];
        images: Map<string, string>;
    }): Promise<{ changedSlideIds: string[] }> {
        this.applied.push(input);
        this.drive.touch(input.id);
        return { changedSlideIds: this.changedSlideIds };
    }

    // eslint-disable-next-line @typescript-eslint/require-await
    async read(id: RemoteFileId): Promise<SlideSummary[]> {
        return this.slides.get(id) ?? [];
    }

    // eslint-disable-next-line @typescript-eslint/require-await
    async thumbnail(input: { id: RemoteFileId; slideObjectId: string }): Promise<Buffer> {
        this.thumbnailCalls.push(input);
        return this.thumbnailPng;
    }
}

/** Растеризатор-двойник: число страниц задаётся, страницы — заглушки. */
export class FakePageRasterizer extends PageRasterizerPort {
    totalPages = 1;
    pageTexts: string[] = [];
    failWith: Error | null = null;
    renderCalls: number[][] = [];
    analyzeCalls = 0;

    // eslint-disable-next-line @typescript-eslint/require-await
    async analyze(): Promise<PageAnalysis[]> {
        if (this.failWith) throw this.failWith;
        this.analyzeCalls += 1;
        return Array.from({ length: this.totalPages }, (_, i) => ({
            page: i + 1,
            text: this.pageTexts[i] ?? 'text',
            blank: false,
        }));
    }

    // eslint-disable-next-line @typescript-eslint/require-await
    async render(input: {
        pdf: Buffer;
        pages: number[];
        maxSidePx: number;
    }): Promise<RenderedPage[]> {
        if (this.failWith) throw this.failWith;
        this.renderCalls.push(input.pages);
        return input.pages.map((page) => ({
            page,
            png: Buffer.from(`png-${String(page)}`),
            text: this.pageTexts[page - 1] ?? 'text',
            blank: false,
        }));
    }

    // eslint-disable-next-line @typescript-eslint/require-await
    async pageCount(): Promise<number> {
        if (this.failWith) throw this.failWith;
        return this.totalPages;
    }
}

/** Оценщик-двойник: возвращает заданный результат или бросает ошибку. */
export class FakeDocumentReview extends DocumentReviewPort {
    result: { status: 'accepted' | 'issues'; issues: DocumentIssue[] } = {
        status: 'accepted',
        issues: [],
    };
    failWith: Error | null = null;
    calls: { kind: GoogleFileKind; pages: number[] }[] = [];

    // eslint-disable-next-line @typescript-eslint/require-await
    async review(input: {
        kind: GoogleFileKind;
        images: { page: number; jpeg: Buffer }[];
    }): Promise<{ status: 'accepted' | 'issues'; issues: DocumentIssue[] }> {
        this.calls.push({ kind: input.kind, pages: input.images.map((i) => i.page) });
        if (this.failWith) throw this.failWith;
        return this.result;
    }
}

export class FakeEmployeeEmail extends EmployeeEmailPort {
    constructor(private readonly emails: Record<string, string | null> = {}) {
        super();
    }

    // eslint-disable-next-line @typescript-eslint/require-await
    async findEmail(userId: string): Promise<string | null> {
        return this.emails[userId] ?? null;
    }
}
