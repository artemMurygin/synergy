import type { EditOutcome } from '../edit-outcome';
import type { PptxEditOperation } from '../presentation/pptx-edit-operation';
import type { PresentationText } from '../presentation/presentation-text';

/** Работа с pptx: чтение текста и точечная правка. */
export abstract class PresentationPort {
    abstract read(input: {
        file: Buffer;
        fromSlide: number;
        maxChars: number;
    }): Promise<PresentationText>;
    abstract edit(input: {
        file: Buffer;
        operations: readonly PptxEditOperation[];
    }): Promise<{ file: Buffer; outcome: EditOutcome }>;
}
