import type { PinoLogger } from 'nestjs-pino';
import { beforeEach, describe, expect, it } from 'vitest';
import { AgentRunContext } from '../../shared/agent-capability';
import { PostSystemMessagePort } from '../assistant/contracts/post-system-message.port';
import { ChatSystemMessagePostedEvent } from '../assistant/contracts/chat-system-message-posted.event';
import { type SystemMessageCommand } from '../assistant/contracts/system-message.command';
import { type NotificationDraft } from '../notifications/domain/notification-draft';
import { ResumeScreeningNotificationRule } from '../notifications/domain/resume-screening-notification.rule';
import { CancelScreeningUseCase } from './application/cancel-screening.use-case';
import { ExplainEvaluationUseCase } from './application/explain-evaluation.use-case';
import { GetScreeningUseCase } from './application/get-screening.use-case';
import { InspectSheetUseCase } from './application/inspect-sheet.use-case';
import { PreviewSearchUseCase } from './application/preview-search.use-case';
import { RecruitingPermissionGuard } from './application/recruiting-permission-guard';
import { RunScreeningStepUseCase } from './application/run-screening-step.use-case';
import { StartScreeningUseCase } from './application/start-screening.use-case';
import { ResumeVerdict } from './domain/resume-verdict';
import { type SearchResumeItem } from './domain/search-resume-item';
import { parseSearchResumeItem } from './infrastructure/hh/search-resume-item.schema';
import { SystemMessageScreeningNotifier } from './infrastructure/assistant/system-message-screening-notifier';
import { ScreeningStepProcessor } from './infrastructure/queue/screening-step.processor';
import { createRecruitingTools } from './interface/agent/recruiting-tools';
import {
    InMemoryClock,
    InMemoryHhAccessToken,
    InMemoryHhResumeSearch,
    InMemoryImageReader,
    InMemoryRecruitingAccess,
    InMemoryResumeEvaluationRepository,
    InMemoryResumeEvaluator,
    InMemoryScreeningQueue,
    InMemoryScreeningRepository,
    InMemoryUnitOfWork,
    InMemorySpreadsheet,
} from './spec/support/in-memory-ports';

/** Чат: сообщения с дедупом по ключу и уведомления, которые из них делает правило notifications. */
class FakeChat extends PostSystemMessagePort {
    readonly messages: SystemMessageCommand[] = [];
    readonly notifications: NotificationDraft[] = [];
    private readonly seen = new Set<string>();
    private readonly rule = new ResumeScreeningNotificationRule();

    request(command: SystemMessageCommand): Promise<void> {
        if (this.seen.has(command.dedupKey)) return Promise.resolve();
        this.seen.add(command.dedupKey);
        this.messages.push(command);
        const event = new ChatSystemMessagePostedEvent({
            aggregateId: command.sessionId,
            ownerId: command.ownerId,
            messageId: this.messages.length,
            topic: command.topic,
            subject: command.subject,
        });
        this.notifications.push(...this.rule.apply(event));
        return Promise.resolve();
    }
}

const item = (id: string): SearchResumeItem =>
    parseSearchResumeItem({
        id,
        alternate_url: `https://hh.ru/resume/${id}`,
        title: `Менеджер ${id}`,
    });

const PLAN = {
    title: 'Менеджеры ВЭД',
    search: { text: 'ВЭД' },
    criteria: { mustHave: ['ВЭД'], niceToHave: [], dealBreakers: [] },
    target: 4,
    sheet: {
        spreadsheetId: 'sheet-1',
        sheetId: 0,
        sheetTitle: 'Лист1',
        linkColumn: 'A',
        summaryColumn: 'B',
        createHeaders: false,
    },
};

const ctx = AgentRunContext.create({ userId: 'u1', threadId: 'chat-1' });
const silentLogger = {
    setContext: (): void => undefined,
    error: (): void => undefined,
    warn: (): void => undefined,
} as unknown as PinoLogger;

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- состав окружения выводится из тела
function build() {
    const screenings = new InMemoryScreeningRepository();
    const evaluations = new InMemoryResumeEvaluationRepository();
    const search = new InMemoryHhResumeSearch([
        { found: 8, pages: 2, items: ['a1', 'a2', 'a3', 'a4'].map(item) },
        { found: 8, pages: 2, items: ['b1', 'b2', 'b3', 'b4'].map(item) },
    ]);
    const sheet = new InMemorySpreadsheet();
    sheet.description = {
        target: PLAN.sheet,
        headersFound: true,
    } as unknown as InMemorySpreadsheet['description'];
    // Чередование match/reject: две подходящих на страницу.
    let counter = 0;
    const mode = { rejectAll: false };
    const evaluator = new InMemoryResumeEvaluator(() => {
        counter += 1;
        return ResumeVerdict.create({
            decision: !mode.rejectAll && counter % 2 === 1 ? 'match' : 'reject',
            score: 7,
            summary: 'Саммари.',
            unverifiable: [],
        });
    });
    const queue = new InMemoryScreeningQueue();
    const chat = new FakeChat();
    const clock = new InMemoryClock();
    const access = new InMemoryRecruitingAccess();
    access.allowed.add('u1');
    const guard = new RecruitingPermissionGuard(access, new InMemoryHhAccessToken());
    const notifier = new SystemMessageScreeningNotifier(chat);
    const runStep = new RunScreeningStepUseCase(
        screenings,
        evaluations,
        search,
        sheet,
        evaluator,
        queue,
        notifier,
        clock,
        new InMemoryUnitOfWork(),
        10,
    );
    const processor = new ScreeningStepProcessor(
        runStep,
        screenings,
        evaluations,
        notifier,
        clock,
        silentLogger,
    );
    const tools = createRecruitingTools(
        {
            inspectSheet: new InspectSheetUseCase(guard, sheet),
            previewSearch: new PreviewSearchUseCase(guard, search),
            imageReader: new InMemoryImageReader(),
            startScreening: new StartScreeningUseCase(guard, screenings, queue, clock),
            getScreening: new GetScreeningUseCase(guard, screenings),
            cancelScreening: new CancelScreeningUseCase(
                guard,
                screenings,
                evaluations,
                notifier,
                clock,
            ),
            explainEvaluation: new ExplainEvaluationUseCase(guard, screenings, evaluations),
            responseMaxChars: 12000,
        },
        ctx,
    );

    /** Выполняет поставленные в очередь шаги, пока они появляются. */
    async function drain(): Promise<void> {
        let done = 0;
        while (done < queue.steps.length) {
            const step = queue.steps[done];
            done += 1;
            await processor.process({
                id: `${step.screeningId}-${String(done)}`,
                data: { screeningId: step.screeningId },
                attemptsMade: 0,
                opts: { attempts: 5 },
            });
        }
        queue.steps.length = 0;
    }

    return { mode, tools, queue, chat, sheet, screenings, access, drain, search };
}

const invoke = async (tool: unknown, input: unknown): Promise<Record<string, unknown>> =>
    JSON.parse(await (tool as { invoke(i: unknown): Promise<string> }).invoke(input)) as Record<
        string,
        unknown
    >;

describe('Подбор резюме: сквозной сценарий', () => {
    let env: ReturnType<typeof build>;

    beforeEach(() => {
        env = build();
    });

    it('пользователь с правом запускает задачу, процессор проходит 2 страницы и пишет без дублей', async () => {
        const started = await invoke(env.tools.startScreening, PLAN);
        expect(started.status).toBe('started');
        expect(started.number).toBe(1);

        await env.drain();

        expect(env.search.calls.map((call) => call.page)).toEqual([0, 1]);
        const links = env.sheet.written.map((row) => row.link);
        expect(links).toHaveLength(4);
        expect(new Set(links).size).toBe(4);

        const screening = [...env.screenings.items.values()][0];
        expect(screening.status).toBe('completed');
        expect(screening.outcome).toEqual({ kind: 'completed', reason: 'target_reached' });
        expect(screening.counters.written).toBe(4);

        expect(env.chat.messages).toHaveLength(1);
        expect(env.chat.messages[0].topic).toBe('resume-screening.completed');
        expect(env.chat.messages[0].dedupKey).toBe(`screening:${screening.id}:completed`);
        expect(env.chat.notifications).toHaveLength(1);
        expect(env.chat.notifications[0].type).toBe('resume-screening.completed');
        expect(env.chat.notifications[0].recipientId).toBe('u1');
    });

    it('второй прогон того же поиска ничего не дублирует', async () => {
        await invoke(env.tools.startScreening, PLAN);
        await env.drain();
        const before = env.sheet.written.length;
        // Отклонённые в первом прогоне в таблице не остаются, повторная оценка их не принимает.
        env.mode.rejectAll = true;

        const second = await invoke(env.tools.startScreening, PLAN);
        expect(second.number).toBe(2);
        await env.drain();

        expect(env.sheet.written).toHaveLength(before);
        expect(new Set(env.sheet.written.map((row) => row.link)).size).toBe(before);
    });

    it('без права инструмент отказывает, задача не создаётся', async () => {
        env.access.allowed.clear();

        const out = await invoke(env.tools.startScreening, PLAN);

        expect(JSON.stringify(out)).toContain('обратиться к администратору');
        expect(env.queue.steps).toHaveLength(0);
        expect(env.screenings.items.size).toBe(0);
    });
});
