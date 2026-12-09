import { type ResumeProjection } from '../resume-projection';
import { type ResumeVerdict } from '../resume-verdict';
import { type ScreeningCriteria } from '../screening-criteria';

export abstract class ResumeEvaluatorPort {
    /** Вердикты по `projection.key`. Пропущенный key в ответе модели -> TransientStepError. */
    abstract evaluate(
        criteria: ScreeningCriteria,
        projections: ResumeProjection[],
    ): Promise<Map<string, ResumeVerdict>>;
}
