import { Injectable } from '@nestjs/common';
import type { EditOutcome } from '../../domain/edit-outcome';
import { PresentationPort, type PresentationImage } from '../../domain/ports/presentation.port';
import type { PptxEditOperation } from '../../domain/presentation/pptx-edit-operation';
import type { PresentationText } from '../../domain/presentation/presentation-text';
import type { PresentationPlan } from '../../domain/presentation/presentation-plan';
import type { PresentationTheme } from '../../domain/presentation/presentation-theme';
import { buildPptx } from './pptx-builder';
import { editPptx } from './pptx-editor';
import { readPptx } from './pptx-reader';

/** Адаптер pptx на `pptxgenjs`: создание по плану раскладки, чтение и точечная правка через разбор XML. */
@Injectable()
export class Presentation extends PresentationPort {
    create(input: {
        plan: PresentationPlan;
        theme: PresentationTheme;
        images: ReadonlyMap<string, PresentationImage>;
    }): Promise<Buffer> {
        return buildPptx(input.plan, input.theme, input.images);
    }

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
