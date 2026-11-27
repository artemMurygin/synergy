import { Injectable } from '@nestjs/common';
import { ArgumentInvalidError } from '../../../shared/errors';
import { ChangeTag } from '../domain/change-tag';
import { SiteMonitorAccessPort } from '../domain/ports/site-monitor-access.port';
import { loadReadableActor } from './load-readable-actor';
import { SiteMonitorReportQueryPort } from './ports/site-monitor-report-query.port';
import { SiteMonitorSettings } from './ports/site-monitor-settings.port';
import { checkInt, checkPeriod, checkSearch } from './read-params';
import type {
    CardFilter,
    PeriodAggregatesView,
    PeriodCardItemView,
    PeriodCursor,
} from './views/site-monitor-report.views';

export interface SearchChangesInPeriodCommand {
    userId: string;
    from: string;
    to: string;
    tags?: readonly string[];
    substantive?: boolean;
    section?: string;
    q?: string;
    limit?: number;
    cursor?: string;
}

export interface SearchChangesInPeriodResult {
    items: PeriodCardItemView[];
    nextCursor: string | null;
    aggregates: PeriodAggregatesView;
}

function encodeCursor(cursor: PeriodCursor): string {
    return Buffer.from(JSON.stringify(cursor), 'utf8').toString('base64url');
}

function decodeCursor(raw: string): PeriodCursor {
    try {
        const value = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as Partial<
            Record<keyof PeriodCursor, unknown>
        >;
        if (
            typeof value.date === 'string' &&
            typeof value.tagRank === 'number' &&
            typeof value.position === 'number' &&
            typeof value.cardKey === 'string' &&
            /^\d{4}-\d{2}-\d{2}$/.test(value.date)
        ) {
            return {
                date: value.date,
                tagRank: value.tagRank,
                position: value.position,
                cardKey: value.cardKey,
            };
        }
    } catch {
        // падаем ниже одной ошибкой
    }
    throw new ArgumentInvalidError('cursor is invalid');
}

/** Карточки опубликованных дней за период с фильтрами дня и агрегатами; для агента (D11). */
@Injectable()
export class SearchChangesInPeriodUseCase {
    constructor(
        private readonly access: SiteMonitorAccessPort,
        private readonly query: SiteMonitorReportQueryPort,
        private readonly settings: SiteMonitorSettings,
    ) {}

    async execute(command: SearchChangesInPeriodCommand): Promise<SearchChangesInPeriodResult> {
        await loadReadableActor(this.access, command.userId);
        const { from, to } = checkPeriod(command.from, command.to, this.settings.maxPeriodDays);
        const limit = checkInt(
            'limit',
            command.limit ?? this.settings.defaultPageSize,
            1,
            this.settings.maxPageSize,
        );
        const filter: CardFilter = {};
        if (command.tags !== undefined) {
            filter.tags = command.tags.map((tag) => ChangeTag.parse(tag).value);
        }
        if (command.substantive !== undefined) filter.substantive = command.substantive;
        if (command.section !== undefined) filter.section = command.section;
        const q = checkSearch(command.q);
        if (q !== undefined) filter.q = q;
        const cursor = command.cursor === undefined ? null : decodeCursor(command.cursor);

        const result = await this.query.searchChangesInPeriod({ from, to, filter, limit, cursor });
        return {
            items: result.items,
            nextCursor: result.next === null ? null : encodeCursor(result.next),
            aggregates: result.aggregates,
        };
    }
}
