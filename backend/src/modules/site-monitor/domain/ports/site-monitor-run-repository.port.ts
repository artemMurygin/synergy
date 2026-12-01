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
    /** `forUpdate` блокирует строку прогона до конца транзакции (publish против параллельных PUT). */
    abstract findById(id: string, options?: { forUpdate?: boolean }): Promise<MonitorRun | null>;
    abstract findPublishedByDate(date: ReportDate): Promise<MonitorRun | null>;
    /**
     * Точечно записывает один принятый снимок, не трогая остальные снимки и статус прогона.
     * Атомарно проверяет `status='uploading'` и «снимок ожидается» (защита от гонки с publish,
     * дублирует инвариант `MonitorRun.acceptShot`) и переключает `object_key` на новый.
     * `null`, если запись отклонена; иначе прежний `object_key` снимка (его объект удаляет вызывающий).
     */
    abstract recordShot(shot: {
        runId: string;
        cardKey: string;
        blockKey: string;
        side: string;
        objectKey: string;
        sizeBytes: number;
    }): Promise<{ previousObjectKey: string | null } | null>;
    /** Пишет статус и снимки. */
    abstract save(run: MonitorRun): Promise<void>;
    abstract deleteRun(id: string): Promise<void>;
    abstract findStale(criteria: StaleRunsCriteria): Promise<StaleRuns>;
}
