import { EssayCheckNotFoundError, EssayCheckNotReadyError } from '../domain/errors';
import type { EssayCheckRepository } from '../domain/ports/essay-check-repository.port';
import type { EssayReportRenderer } from '../domain/ports/essay-report-renderer.port';

export interface RenderEssayCheckReportDeps {
    readonly repository: EssayCheckRepository;
    readonly renderer: EssayReportRenderer;
    readonly now: () => Date;
}

export class RenderEssayCheckReportUseCase {
    constructor(private readonly deps: RenderEssayCheckReportDeps) {}

    async execute(input: { id: string }): Promise<{ fileName: string; buffer: Buffer }> {
        const check = await this.deps.repository.findById(input.id);
        if (!check) throw new EssayCheckNotFoundError();
        if (check.status !== 'done') throw new EssayCheckNotReadyError();

        const generatedAt = this.deps.now();
        const buffer = await this.deps.renderer.render({ check, generatedAt });
        const date = generatedAt.toISOString().slice(0, 10);
        return { fileName: `essay-check-${date}.pdf`, buffer };
    }
}
