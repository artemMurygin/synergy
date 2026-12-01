export type CatalogDocumentKind =
    | 'curriculum'
    | 'product_presentation'
    | 'qualification_curriculum'
    | 'qualification_presentation';

/** Документ записи каталога; `url` только http/https, иначе null (тогда текст в `note`). */
export interface CatalogDocument {
    readonly kind: CatalogDocumentKind;
    readonly title: string;
    readonly note: string | null;
    readonly url: string | null;
}

export function isSafeDocumentUrl(raw: string): boolean {
    try {
        const { protocol } = new URL(raw);
        return protocol === 'http:' || protocol === 'https:';
    } catch {
        return false;
    }
}
