export interface EssayTextExtractor {
    /** Throws EssayFileUnsupportedError / EssayFileUnreadableError. */
    extract(input: {
        buffer: Buffer;
        fileName: string;
    }): Promise<{ text: string; source: 'docx' | 'pdf' }>;
}
