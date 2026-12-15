import type { DocumentIssue } from '../verification/document-issue';
import type { OfficeFileKind } from '../verification/office-file-kind';

/** Структурная проверка OOXML-пакета; пустой массив — пакет корректен. */
export abstract class OoxmlValidatorPort {
    abstract validate(input: { file: Buffer; kind: OfficeFileKind }): Promise<DocumentIssue[]>;
}
