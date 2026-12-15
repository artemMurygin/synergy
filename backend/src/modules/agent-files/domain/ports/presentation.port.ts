import type { EditOutcome } from '../edit-outcome';
import type { PresentationPlan } from '../presentation/presentation-plan';
import type { PresentationTheme } from '../presentation/presentation-theme';

/** Изображение для вставки в слайд; ключ в `images` — имя файла из элемента `image`. */
export interface PresentationImage {
    readonly mediaType: string;
    readonly data: Buffer;
}

/** Текст презентации для чтения агентом; состав уточняет группа 7. */
export interface PresentationText {
    readonly slides: readonly unknown[];
    readonly skippedImages: number;
    readonly nextSlide?: number;
}

/** Операция точечной правки pptx; состав уточняет группа 7. */
export interface PresentationEditOperation {
    readonly type: string;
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
        operations: readonly PresentationEditOperation[];
    }): Promise<{ file: Buffer; outcome: EditOutcome }>;
}
