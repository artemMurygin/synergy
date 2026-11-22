export type SearchDocumentOwnerType = 'program' | 'course';

/** Поисковый документ программы или курса до записи в БД. */
export interface SearchDocumentDraft {
    readonly ownerType: SearchDocumentOwnerType;
    readonly ownerId: string;
    readonly summary: string;
    readonly contentHash: string;
}
