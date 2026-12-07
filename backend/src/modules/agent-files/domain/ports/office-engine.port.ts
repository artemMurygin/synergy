import type { ConversionTarget } from '../conversion-target';
import type { RecalcReport } from '../recalc-report';
import type { WorkspaceFileName } from '../workspace-file-name';

export interface RenderedPage {
    page: number;
    png: Buffer;
    text: string;
}

export interface RenderResult {
    pageCount: number;
    pages: RenderedPage[];
}

/** LibreOffice: конвертация, пересчёт формул и рендер страниц. */
export abstract class OfficeEnginePort {
    /** Результат пишется в папку под `outName`. */
    abstract convert(
        workspaceId: string,
        source: WorkspaceFileName,
        target: ConversionTarget,
        outName: WorkspaceFileName,
    ): Promise<void>;
    /** Значения формул записываются в файл на месте. */
    abstract recalc(workspaceId: string, file: WorkspaceFileName): Promise<RecalcReport>;
    /** PNG только в памяти, в папку не пишутся. */
    abstract render(
        workspaceId: string,
        file: WorkspaceFileName,
        pages: { from: number; to: number },
    ): Promise<RenderResult>;
}
