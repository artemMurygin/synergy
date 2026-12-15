import type { EditOutcome } from '../edit-outcome';
import type { PptxEditOperation } from '../presentation/pptx-edit-operation';
import type { PresentationPlan } from '../presentation/presentation-plan';
import type { PresentationTheme } from '../presentation/presentation-theme';
import type { PresentationText } from '../presentation/presentation-text';

/** Изображение для вставки в слайд; ключ в `images` — имя файла из элемента `image`. */
export interface PresentationImage {
    readonly mediaType: string;
    readonly data: Buffer;
}

/** Работа с pptx: создание по плану раскладки, чтение текста и точечная правка. */
export abstract class PresentationPort {
    abstract create(input: {
        plan: PresentationPlan;
        theme: PresentationTheme;
        images: ReadonlyMap<string, PresentationImage>;
    }): Promise<Buffer>;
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
