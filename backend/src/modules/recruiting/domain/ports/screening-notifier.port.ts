import { type ResumeEvaluation } from '../resume-evaluation';
import { type Screening } from '../screening';

export abstract class ScreeningNotifierPort {
    /** Итоговое сообщение в чат `sessionId`; не дублируется (dedupKey screening:<id>:<status>). */
    abstract finished(screening: Screening, top: ResumeEvaluation[]): Promise<void>;
}
