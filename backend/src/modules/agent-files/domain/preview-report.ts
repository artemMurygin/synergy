export interface PagePreview {
    page: number;
    /** Описание вёрстки от vision-модели; null без vision. */
    description: string | null;
    text: string;
}

export interface PreviewReport {
    pageCount: number;
    pages: PagePreview[];
    visionAvailable: boolean;
    /** Пояснения агенту: отброшенные страницы, сбои vision, обрезка списка. */
    notes: string[];
}
