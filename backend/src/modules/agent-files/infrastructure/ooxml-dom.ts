import { DOMParser, Element, XMLSerializer, type Document } from '@xmldom/xmldom';
import JSZip from 'jszip';
import { WorkspaceError, WorkspaceErrorCode } from '../domain/errors';
import { assertZipWithinLimits } from './zip-guard';

/** Пространства имён OOXML: WordprocessingML, DrawingML, PresentationML, отношения. */
export const NS = {
    w: 'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
    a: 'http://schemas.openxmlformats.org/drawingml/2006/main',
    p: 'http://schemas.openxmlformats.org/presentationml/2006/main',
    r: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
} as const;

export type OoxmlPrefix = keyof typeof NS;

/** Защита от «zip-бомбы»: распакованная часть не больше этого размера. */
const MAX_PART_BYTES = 50 * 1024 * 1024;
const OLE_SIGNATURE = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);

const corrupted = (detail: string, cause?: unknown): WorkspaceError =>
    new WorkspaceError(
        WorkspaceErrorCode.Corrupted,
        `Файл повреждён: ${detail}`,
        cause instanceof Error ? cause : undefined,
    );

/**
 * Части OOXML-архива как DOM. Части разбираются по требованию; при `save` переписываются только
 * помеченные `touch`, остальные части архива остаются без изменений.
 */
export class OoxmlDom {
    private readonly parsed = new Map<string, Document>();
    private readonly touched = new Set<string>();

    private constructor(private readonly zip: JSZip) {}

    /** Открывает архив: проверка лимитов распаковки до чтения; пароль и битый zip — понятные ошибки. */
    static async open(data: Buffer): Promise<OoxmlDom> {
        if (data.subarray(0, OLE_SIGNATURE.length).equals(OLE_SIGNATURE)) {
            throw new WorkspaceError(
                WorkspaceErrorCode.PasswordProtected,
                'Файл защищён паролем (или это старый формат Office); нужна версия без пароля',
            );
        }
        assertZipWithinLimits(data);
        try {
            return new OoxmlDom(await JSZip.loadAsync(data));
        } catch (error) {
            throw corrupted('не удалось прочитать архив', error);
        }
    }

    hasPart(path: string): boolean {
        return this.zip.file(path) !== null;
    }

    /** Имена всех частей архива (без папок). */
    partNames(): string[] {
        return Object.values(this.zip.files)
            .filter((file) => !file.dir)
            .map((file) => file.name);
    }

    /** Добавляет или заменяет часть архива готовым текстом. */
    addPart(path: string, content: string): void {
        this.parsed.delete(path);
        this.touched.delete(path);
        this.zip.file(path, content);
    }

    /** Удаляет часть из архива (если есть). */
    removePart(path: string): void {
        this.parsed.delete(path);
        this.touched.delete(path);
        this.zip.remove(path);
    }

    /** DOM части; повторный вызов возвращает тот же документ. Нет части или битый XML — «файл повреждён». */
    async part(path: string): Promise<Document> {
        const cached = this.parsed.get(path);
        if (cached !== undefined) return cached;
        const file = this.zip.file(path);
        if (file === null) throw corrupted(`нет части ${path}`);
        const data = await file.async('nodebuffer');
        if (data.length > MAX_PART_BYTES) throw corrupted(`часть ${path} слишком велика`);
        try {
            const document = new DOMParser().parseFromString(data.toString('utf8'), 'text/xml');
            this.parsed.set(path, document);
            return document;
        } catch (error) {
            throw corrupted(`не удалось разобрать ${path}`, error);
        }
    }

    /** Отмечает часть изменённой: при `save` она будет сериализована заново. */
    touch(path: string): void {
        if (!this.parsed.has(path)) throw new Error(`Часть ${path} не открыта`);
        this.touched.add(path);
    }

    async save(): Promise<Buffer> {
        const serializer = new XMLSerializer();
        for (const path of this.touched) {
            const document = this.parsed.get(path);
            if (document !== undefined) this.zip.file(path, serializer.serializeToString(document));
        }
        return this.zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    }

    /** Дочерние элементы; с `prefix` и `local` — только указанного имени. */
    static children(parent: Element, prefix?: OoxmlPrefix, local?: string): Element[] {
        const result: Element[] = [];
        for (let node = parent.firstChild; node !== null; node = node.nextSibling) {
            if (!(node instanceof Element)) continue;
            const element = node;
            if (local !== undefined && element.localName !== local) continue;
            if (prefix !== undefined && element.namespaceURI !== NS[prefix]) continue;
            result.push(element);
        }
        return result;
    }

    static child(parent: Element, prefix: OoxmlPrefix, local: string): Element | undefined {
        return OoxmlDom.children(parent, prefix, local)[0];
    }

    /** Значение атрибута в пространстве имён (`w:val`); нет атрибута — undefined. */
    static attr(element: Element, prefix: OoxmlPrefix, local: string): string | undefined {
        const value = element.getAttributeNS(NS[prefix], local);
        return value === null || (value === '' && !element.hasAttributeNS(NS[prefix], local))
            ? undefined
            : value;
    }

    /** Корневой элемент документа. */
    static root(document: Document): Element {
        if (document.documentElement === null) throw corrupted('в части нет корневого элемента');
        return document.documentElement;
    }

    static isElement(element: Element, prefix: OoxmlPrefix, local: string): boolean {
        return element.namespaceURI === NS[prefix] && element.localName === local;
    }
}
