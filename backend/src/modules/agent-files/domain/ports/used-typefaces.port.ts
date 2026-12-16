import type { OfficeFileKind } from '../verification/office-file-kind';

/** Имена шрифтов, которые office-файл задаёт явно; нечитаемый файл — пустой список. */
export abstract class UsedTypefacesPort {
    abstract list(input: { file: Buffer; kind: OfficeFileKind }): Promise<string[]>;
}
