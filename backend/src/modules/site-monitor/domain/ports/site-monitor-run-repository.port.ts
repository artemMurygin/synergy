import type { MonitorRun } from '../monitor-run';
import type { ReportDate } from '../report-date';
import type { RunDraft } from '../run-draft';

export interface StaleRunsCriteria {
    /** Черновики `uploading`, созданные раньше этого момента. */
    uploadingBefore: Date;
    /** Любые вытесненные прогоны. */
    supersededAny: true;
    /** Опубликованные прогоны, чья дата раньше этой (снимки на удаление). */
    publishedShotsBefore: ReportDate;
}

export interface StaleRuns {
    drafts: string[];
    superseded: string[];
    expiredShots: string[];
}

export abstract class SiteMonitorRunRepositoryPort {
    /** Одна транзакция, пакетные вставки: прогон, карточки, блоки, снимки, страницы. */
    abstract createDraft(run: MonitorRun, draft: RunDraft): Promise<void>;
    abstract findById(id: string): Promise<MonitorRun | null>;
    abstract findPublishedByDate(date: ReportDate): Promise<MonitorRun | null>;
    /** Пишет статус и снимки. */
    abstract save(run: MonitorRun): Promise<void>;
    abstract deleteRun(id: string): Promise<void>;
    abstract findStale(criteria: StaleRunsCriteria): Promise<StaleRuns>;
}
