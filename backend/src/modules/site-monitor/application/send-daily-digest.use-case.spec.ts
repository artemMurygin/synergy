import { describe, expect, it, vi, type Mock } from 'vitest';
import type { PinoLogger } from 'nestjs-pino';
import {
    PermanentDeliveryError,
    RetryLaterDeliveryError,
} from '../../../shared/outbox/domain/delivery-errors';
import {
    GroupChatMessengerPort,
    GroupChatPermanentError,
    GroupChatRejectedError,
    GroupChatTransientError,
    GroupChatUnavailableError,
    type GroupChatMessage,
    type SentGroupChatMessage,
} from '../../telegram/contracts/group-chat-messenger';
import { DailyDigest } from '../domain/daily-digest';
import { DailyDigestRepositoryPort } from '../domain/ports/daily-digest-repository.port';
import { ReportDate } from '../domain/report-date';
import { type SiteMonitorDigestSettings } from './ports/site-monitor-digest-settings.port';
import { SiteMonitorReportQueryPort } from './ports/site-monitor-report-query.port';
import type {
    CardListView,
    ReliabilityView,
    RunOverviewView,
} from './views/site-monitor-report.views';
import { SendDailyDigestUseCase } from './send-daily-digest.use-case';
import { FixedClock, NOW } from './test-doubles';

class MutableClock extends FixedClock {
    offsetMs = 0;

    override now(): Date {
        return new Date(super.now().getTime() + this.offsetMs);
    }
}

const DATE = ReportDate.parse('2026-11-26');
const RUN_ID = 'run-1';

class InMemoryDigests extends DailyDigestRepositoryPort {
    digest: DailyDigest | null = null;

    readonly saved: string[] = [];

    saveFailsOnStatus: string | null = null;

    /** Сколько первых сохранений статуса `saveFailsOnStatus` упадёт; Infinity — всегда. */
    saveFailures = Infinity;

    async createIfAbsent(date: ReportDate, runId: string): Promise<void> {
        this.digest ??= DailyDigest.createPending(date, runId);
        return Promise.resolve();
    }

    async reserve(date: ReportDate, now: Date, staleBefore: Date): Promise<DailyDigest | null> {
        const current = this.digest;
        if (current === null) return Promise.resolve(null);
        const free = current.status === 'pending' || current.isReservationStale(staleBefore);
        if (!free) return Promise.resolve(null);
        const copy = current.clone();
        copy.reserve(now, staleBefore);
        this.digest = copy.clone();
        return Promise.resolve(copy);
    }

    async find(): Promise<DailyDigest | null> {
        return Promise.resolve(this.digest);
    }

    async save(digest: DailyDigest): Promise<void> {
        if (this.saveFailsOnStatus === digest.status && this.saveFailures > 0) {
            this.saveFailures -= 1;
            return Promise.reject(new Error('connection reset'));
        }
        this.digest = digest.clone();
        this.saved.push(digest.status);
        return Promise.resolve();
    }
}

class FakeMessenger extends GroupChatMessengerPort {
    readonly sent: GroupChatMessage[] = [];

    failWith: Error | null = null;

    async send(message: GroupChatMessage): Promise<SentGroupChatMessage> {
        if (this.failWith !== null) return Promise.reject(this.failWith);
        this.sent.push(message);
        return Promise.resolve({ messageId: 777n });
    }
}

const overview = {
    runId: RUN_ID,
    date: '2026-11-26',
    oldDate: '2026-11-24',
    pagesChecked: 13346,
    publishedAt: NOW,
    tabs: { changed: { pages: 446, cards: 309 }, added: 26, removed: 0, reliability: 7 },
    tags: [{ tag: 'новый контент', cards: 5 }],
    sections: [],
    descriptions: { model: 1, template: 0, none: 0 },
} as unknown as RunOverviewView;

const reliability = {
    notDownloaded: [{ url: 'u', title: null, result: null, httpStatus: null }],
    doubtful: [{ url: 'a', title: null, reasons: [] }],
} as unknown as ReliabilityView;

class FakeQuery extends SiteMonitorReportQueryPort {
    searchChangesInPeriod(): never {
        throw new Error('not used');
    }
    pageHistory(): never {
        throw new Error('not used');
    }
    listCardsFilter: unknown = null;

    pageArg: unknown = null;

    overviewResult: RunOverviewView | null = overview;

    overviewRunIds: string[] = [];

    async overview(runId: string): Promise<RunOverviewView | null> {
        this.overviewRunIds.push(runId);
        return Promise.resolve(this.overviewResult);
    }

    async listCards(_runId: string, filter: unknown, page: unknown): Promise<CardListView> {
        this.listCardsFilter = filter;
        this.pageArg = page;
        return Promise.resolve({
            items: [{ title: 'Бакалавриат', summary: 'Сроки' }],
            total: 1,
            totalAll: 1,
        } as unknown as CardListView);
    }

    async reliability(): Promise<ReliabilityView | null> {
        return Promise.resolve(reliability);
    }

    listRuns = vi.fn();

    findPublishedRun = vi.fn(async () =>
        Promise.resolve({
            runId: RUN_ID,
            date: '2026-11-26',
            oldDate: '2026-11-24',
            pagesChecked: 13346,
            publishedAt: NOW,
        }),
    );

    getCard = vi.fn();

    findPublishedShot = vi.fn();

    listAddedPages = vi.fn();

    listRemovedPages = vi.fn();
}

function settings(over: Partial<SiteMonitorDigestSettings> = {}): SiteMonitorDigestSettings {
    return {
        chatId: -1001234n,
        botConfigured: true,
        portalUrl: 'https://portal.example.ru',
        reservationMs: 120_000,
        ...over,
    };
}

function setup(over: Partial<SiteMonitorDigestSettings> = {}): SetupResult {
    const clock = new MutableClock();
    const digests = new InMemoryDigests();
    const messenger = new FakeMessenger();
    const query = new FakeQuery();
    const logger = { setContext: vi.fn(), warn: vi.fn(), error: vi.fn(), info: vi.fn() };
    const useCase = new SendDailyDigestUseCase(
        digests,
        query,
        messenger,
        settings(over),
        clock,
        logger as unknown as PinoLogger,
    );
    return { digests, messenger, query, logger, clock, useCase };
}

interface SetupResult {
    digests: InMemoryDigests;
    messenger: FakeMessenger;
    query: FakeQuery;
    logger: { setContext: Mock; warn: Mock; error: Mock; info: Mock };
    clock: MutableClock;
    useCase: SendDailyDigestUseCase;
}

const command = { runId: RUN_ID, date: '2026-11-26' };

describe('SendDailyDigestUseCase', () => {
    it('sends the digest and records sent with the message id', async () => {
        const { digests, messenger, query, useCase } = setup();
        await expect(useCase.execute(command)).resolves.toEqual({ outcome: 'sent' });
        expect(messenger.sent).toHaveLength(1);
        expect(messenger.sent[0].chatId).toBe(-1001234n);
        expect(messenger.sent[0].html).toContain('26 ноября 2026');
        expect(messenger.sent[0].html).toContain('Бакалавриат');
        expect(messenger.sent[0].html).toContain('1 не скачалась, 1 под сомнением');
        expect(messenger.sent[0].html).toContain(
            'https://portal.example.ru/site-monitor/2026-11-26',
        );
        expect(query.listCardsFilter).toEqual({ substantive: true });
        expect(query.pageArg).toEqual({ page: 1, pageSize: 3 });
        expect(digests.digest?.status).toBe('sent');
        expect(digests.digest?.telegramMessageId).toBe(777n);
    });

    it('does not send again once handled', async () => {
        const { messenger, useCase } = setup();
        await useCase.execute(command);
        await expect(useCase.execute(command)).resolves.toEqual({ outcome: 'already_handled' });
        expect(messenger.sent).toHaveLength(1);
    });

    it('asks to retry while another delivery holds a fresh reservation', async () => {
        const { digests, messenger, useCase } = setup();
        const held = DailyDigest.createPending(DATE, RUN_ID);
        held.reserve(new Date(NOW.getTime() - 10_000), new Date(0));
        digests.digest = held;
        await expect(useCase.execute(command)).rejects.toBeInstanceOf(RetryLaterDeliveryError);
        expect(messenger.sent).toHaveLength(0);
    });

    it('takes over a stale reservation', async () => {
        const { digests, messenger, useCase } = setup();
        const held = DailyDigest.createPending(DATE, RUN_ID);
        held.reserve(new Date(NOW.getTime() - 600_000), new Date(0));
        digests.digest = held;
        await expect(useCase.execute(command)).resolves.toEqual({ outcome: 'sent' });
        expect(messenger.sent).toHaveLength(1);
    });

    it('returns to pending and asks to retry on a transient failure', async () => {
        const { digests, messenger, useCase } = setup();
        messenger.failWith = new GroupChatTransientError('502', 5000);
        const error = await useCase.execute(command).catch((e: unknown) => e);
        expect(error).toBeInstanceOf(RetryLaterDeliveryError);
        expect((error as RetryLaterDeliveryError).retryAfterMs).toBe(5000);
        expect(digests.digest?.status).toBe('pending');
        // the next attempt sends
        messenger.failWith = null;
        await expect(useCase.execute(command)).resolves.toEqual({ outcome: 'sent' });
    });

    it('uses a default pause when Telegram gives no retry_after', async () => {
        const { messenger, useCase } = setup();
        messenger.failWith = new GroupChatTransientError('network');
        const error = await useCase.execute(command).catch((e: unknown) => e);
        expect((error as RetryLaterDeliveryError).retryAfterMs).toBeGreaterThan(0);
    });

    it.each([
        ['unavailable', new GroupChatUnavailableError('bot kicked')],
        ['rejected', new GroupChatRejectedError('bad request')],
        ['permanently failing', new GroupChatPermanentError('conflict')],
        ['failing unexpectedly', new Error('boom')],
    ])('fails permanently when the chat is %s', async (_name, failure) => {
        const { digests, messenger, logger, useCase } = setup();
        messenger.failWith = failure;
        await expect(useCase.execute(command)).rejects.toBeInstanceOf(PermanentDeliveryError);
        expect(digests.digest?.status).toBe('failed');
        const expectedReason =
            failure instanceof GroupChatUnavailableError
                ? 'chat_unavailable'
                : failure instanceof GroupChatRejectedError
                  ? `rejected: ${failure.message}`
                  : `permanent: ${failure.message}`;
        expect(digests.digest?.failureReason).toBe(expectedReason);
        expect(logger.error).toHaveBeenCalled();
    });

    it('retries saving sent with the same message id and sends only one message', async () => {
        const { digests, messenger, useCase } = setup();
        digests.saveFailsOnStatus = 'sent';
        digests.saveFailures = 1;
        await expect(useCase.execute(command)).resolves.toEqual({ outcome: 'sent' });
        expect(messenger.sent).toHaveLength(1);
        expect(digests.digest?.status).toBe('sent');
        expect(digests.digest?.telegramMessageId).toBe(777n);
    });

    it('fails permanently and never sends a second message when sent cannot be saved', async () => {
        const { digests, messenger, logger, clock, useCase } = setup();
        digests.saveFailsOnStatus = 'sent';
        await expect(useCase.execute(command)).rejects.toBeInstanceOf(PermanentDeliveryError);
        expect(messenger.sent).toHaveLength(1);
        expect(logger.error).toHaveBeenCalledWith(
            expect.objectContaining({ date: '2026-11-26', messageId: '777' }),
            expect.any(String),
        );
        expect(digests.digest?.status).toBe('failed');
        expect(digests.digest?.failureReason).toBe('sent_not_recorded: messageId=777');
        expect(digests.digest?.telegramMessageId).toBe(777n);
        // Повторная доставка того же события после истечения резерва.
        clock.offsetMs = 10 * 120_000;
        await expect(useCase.execute(command)).resolves.toEqual({ outcome: 'already_handled' });
        expect(messenger.sent).toHaveLength(1);
    });

    it('logs and leaves the row sending when even the fallback record cannot be saved', async () => {
        const { digests, messenger, logger, useCase } = setup();
        const original = digests.save.bind(digests);
        digests.save = async (digest: DailyDigest) => {
            if (digest.status === 'sent' || digest.status === 'failed') {
                return Promise.reject(new Error('db down'));
            }
            return original(digest);
        };
        await expect(useCase.execute(command)).rejects.toBeInstanceOf(PermanentDeliveryError);
        expect(messenger.sent).toHaveLength(1);
        expect(digests.digest?.status).toBe('sending');
        expect(logger.error).toHaveBeenCalledTimes(2);
    });

    it('keeps errors before sending retryable', async () => {
        const { digests, messenger, useCase } = setup();
        digests.reserve = () => Promise.reject(new Error('connection reset'));
        const result = useCase.execute(command);
        await expect(result).rejects.toThrow('connection reset');
        await expect(result).rejects.not.toBeInstanceOf(PermanentDeliveryError);
        expect(messenger.sent).toHaveLength(0);
    });

    it.each([
        ['chat id', { chatId: null }],
        ['bot token', { botConfigured: false }],
    ])('skips with not_configured when there is no %s', async (_name, over) => {
        const { digests, messenger, logger, useCase } = setup(over);
        await expect(useCase.execute(command)).resolves.toEqual({ outcome: 'skipped' });
        expect(messenger.sent).toHaveLength(0);
        expect(digests.digest?.status).toBe('skipped');
        expect(digests.digest?.failureReason).toBe('not_configured');
        expect(logger.warn).toHaveBeenCalled();
    });

    it('composes the digest from the currently published run of the date, not the event run', async () => {
        const { digests, messenger, query, useCase } = setup();
        query.findPublishedRun.mockResolvedValue({
            runId: 'republished-run',
            date: '2026-11-26',
            oldDate: '2026-11-24',
            pagesChecked: 1,
            publishedAt: NOW,
        });
        await expect(useCase.execute(command)).resolves.toEqual({ outcome: 'sent' });
        expect(query.overviewRunIds).toEqual(['republished-run']);
        expect(digests.digest?.runId).toBe('republished-run');
        expect(messenger.sent).toHaveLength(1);
    });

    it('fails permanently when the run has no published overview', async () => {
        const { digests, query, useCase } = setup();
        query.overviewResult = null;
        await expect(useCase.execute(command)).rejects.toBeInstanceOf(PermanentDeliveryError);
        expect(digests.digest?.status).toBe('failed');
    });

    it('records the event run id when no run is published for the date', async () => {
        const { digests, query, useCase } = setup();
        query.findPublishedRun.mockResolvedValue(null as never);
        await expect(useCase.execute(command)).rejects.toBeInstanceOf(PermanentDeliveryError);
        expect(digests.digest?.runId).toBe(RUN_ID);
        expect(digests.digest?.status).toBe('failed');
    });
});
