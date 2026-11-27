import type { ShotSide } from '../../domain/block-shot';
import type {
    AddedPageFilter,
    AddedPagesView,
    CardDetailView,
    CardFilter,
    CardListView,
    PublishedRunView,
    PublishedShotView,
    ReliabilityView,
    RemovedPageFilter,
    RemovedPagesView,
    ReportDateString,
    RunListView,
    RunOverviewView,
} from '../views/site-monitor-report.views';

/** Чтение отчётов монитора; видит только прогоны со статусом `published`. */
export abstract class SiteMonitorReportQueryPort {
    /** Опубликованные дни по убыванию; `before` — строго раньше этой даты. */
    abstract listRuns(input: {
        limit: number;
        before: ReportDateString | null;
    }): Promise<RunListView>;

    /** `date` — `YYYY-MM-DD` или `latest` (последний опубликованный день). */
    abstract findPublishedRun(date: string): Promise<PublishedRunView | null>;

    abstract overview(runId: string): Promise<RunOverviewView | null>;

    abstract listCards(
        runId: string,
        filter: CardFilter,
        page: { page: number; pageSize: number },
    ): Promise<CardListView>;

    abstract getCard(runId: string, cardKey: string): Promise<CardDetailView | null>;

    abstract listAddedPages(runId: string, filter: AddedPageFilter): Promise<AddedPagesView>;

    abstract listRemovedPages(runId: string, filter: RemovedPageFilter): Promise<RemovedPagesView>;

    abstract reliability(runId: string): Promise<ReliabilityView | null>;

    /** Снимок по строке карточки; null, если прогон не опубликован или снимка нет. */
    abstract findPublishedShot(
        cardRowId: string,
        blockKey: string,
        side: ShotSide,
    ): Promise<PublishedShotView | null>;
}
