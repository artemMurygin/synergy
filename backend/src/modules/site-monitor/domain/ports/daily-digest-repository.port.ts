import type { DailyDigest } from '../daily-digest';
import type { ReportDate } from '../report-date';

export abstract class DailyDigestRepositoryPort {
    /** `ON CONFLICT DO NOTHING`: одна сводка на дату. */
    abstract createIfAbsent(date: ReportDate, runId: string): Promise<void>;
    /**
     * Условный `UPDATE ... RETURNING`: берёт pending или sending с резервом старше `staleBefore`.
     * null — сводку нельзя резервировать (уже обработана или резерв свежий).
     */
    abstract reserve(date: ReportDate, now: Date, staleBefore: Date): Promise<DailyDigest | null>;
    abstract save(digest: DailyDigest): Promise<void>;
}
