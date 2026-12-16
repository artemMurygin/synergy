import type { ContentHash } from './content-hash';

/** Связь PDF с исходником, из которого он получен экспортом: основа допуска PDF к публикации. */
export class PdfProvenance {
    private constructor(
        readonly pdfName: string,
        readonly pdfHash: ContentHash,
        readonly sourceName: string,
        readonly sourceHash: ContentHash,
    ) {}

    static of(input: {
        pdfName: string;
        pdfHash: ContentHash;
        sourceName: string;
        sourceHash: ContentHash;
    }): PdfProvenance {
        return new PdfProvenance(input.pdfName, input.pdfHash, input.sourceName, input.sourceHash);
    }
}
