import type { ConversionTarget } from '../../domain/conversion-target';
import { OfficeEnginePort, type RenderResult } from '../../domain/ports/office-engine.port';
import type { RecalcReport } from '../../domain/recalc-report';
import type { WorkspaceFileName } from '../../domain/workspace-file-name';

/** Двойник LibreOffice: поведение задаётся хуками, вызовы записываются. */
export class FakeOfficeEngine extends OfficeEnginePort {
    readonly converts: { source: string; target: ConversionTarget; outName: string }[] = [];
    readonly recalcs: string[] = [];
    readonly renders: { file: string; from: number; to: number }[] = [];
    onConvert: (outName: WorkspaceFileName) => void | Promise<void> = () => undefined;
    onRecalc: (file: WorkspaceFileName) => RecalcReport | Promise<RecalcReport> = () => {
        throw new Error('onRecalc not set');
    };
    /** Всего страниц в «документе»; render отдаёт пересечение запрошенного диапазона с 1..pageCount. */
    pageCount = 3;
    failRender: Error | null = null;
    /** Размер результата конвертации, который записывает тест в onConvert. */
    outSize = 10;
    /** Выполняется внутри вызова (для проверки удержания слота). */
    duringCall: () => void = () => undefined;

    async convert(
        _workspaceId: string,
        source: WorkspaceFileName,
        target: ConversionTarget,
        outName: WorkspaceFileName,
    ): Promise<void> {
        this.duringCall();
        this.converts.push({ source: source.value, target, outName: outName.value });
        await this.onConvert(outName);
    }

    async recalc(_workspaceId: string, file: WorkspaceFileName): Promise<RecalcReport> {
        this.duringCall();
        this.recalcs.push(file.value);
        return this.onRecalc(file);
    }

    render(
        _workspaceId: string,
        file: WorkspaceFileName,
        pages: { from: number; to: number },
    ): Promise<RenderResult> {
        this.duringCall();
        this.renders.push({ file: file.value, ...pages });
        if (this.failRender !== null) return Promise.reject(this.failRender);
        const rendered = [];
        for (let page = pages.from; page <= Math.min(pages.to, this.pageCount); page += 1) {
            rendered.push({
                page,
                png: Buffer.from(`png-${String(page)}`),
                text: `text ${String(page)}`,
            });
        }
        return Promise.resolve({ pageCount: this.pageCount, pages: rendered });
    }
}
