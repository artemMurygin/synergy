import { Injectable } from '@nestjs/common';
import type { EditOutcome } from '../../domain/edit-outcome';
import { PresentationPort } from '../../domain/ports/presentation.port';
import type { PptxEditOperation } from '../../domain/presentation/pptx-edit-operation';
import type { PresentationText } from '../../domain/presentation/presentation-text';
import { editPptx } from './pptx-editor';
import { readPptx } from './pptx-reader';

/** Адаптер pptx на `pptxgenjs`: чтение и точечная правка через разбор XML. */
@Injectable()
export class Presentation extends PresentationPort {
    read(input: { file: Buffer; fromSlide: number; maxChars: number }): Promise<PresentationText> {
        return readPptx(input.file, input.fromSlide, input.maxChars);
    }

    edit(input: {
        file: Buffer;
        operations: readonly PptxEditOperation[];
    }): Promise<{ file: Buffer; outcome: EditOutcome }> {
        return editPptx(input.file, input.operations);
    }
}
