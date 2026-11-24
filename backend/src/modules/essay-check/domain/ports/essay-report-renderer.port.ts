import type { EssayCheck } from '../essay-check';

export interface EssayReportRenderer {
    render(input: { check: EssayCheck; generatedAt: Date }): Promise<Buffer>;
}
