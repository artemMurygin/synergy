import { Injectable } from '@nestjs/common';
import type { EditOutcome } from '../../domain/edit-outcome';
import {
    PresentationPort,
    type PresentationEditOperation,
    type PresentationImage,
    type PresentationText,
} from '../../domain/ports/presentation.port';
import type { PresentationPlan } from '../../domain/presentation/presentation-plan';
import type { PresentationTheme } from '../../domain/presentation/presentation-theme';
import { buildPptx } from './pptx-builder';

/** Адаптер pptx на `pptxgenjs`: создание по плану раскладки; чтение и правку добавляет группа 7. */
@Injectable()
export class Presentation extends PresentationPort {
    create(input: {
        plan: PresentationPlan;
        theme: PresentationTheme;
        images: ReadonlyMap<string, PresentationImage>;
    }): Promise<Buffer> {
        return buildPptx(input.plan, input.theme, input.images);
    }

    read(_input: { file: Buffer; fromSlide: number; maxChars: number }): Promise<PresentationText> {
        return Promise.reject(new Error('Чтение pptx не реализовано'));
    }

    edit(_input: {
        file: Buffer;
        operations: readonly PresentationEditOperation[];
    }): Promise<{ file: Buffer; outcome: EditOutcome }> {
        return Promise.reject(new Error('Правка pptx не реализована'));
    }
}
