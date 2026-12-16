import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import {
    GroupChatMessengerPort,
    GroupChatPermanentError,
    GroupChatRejectedError,
    GroupChatTransientError,
    GroupChatUnavailableError,
} from '../../../telegram/contracts/group-chat-messenger';
import {
    BuildPersonalReportUseCase,
    type EmployeePhrasingDebug,
} from './build-personal-report.use-case';
import { PersonalReportSettingsPort } from './personal-report-settings.port';

export interface SendTestPersonalReportInput {
    readonly departmentId: string;
    readonly formedAt: Date;
    /** Без чата — тестовый чат из конфига; чат руководителя не подставляется. */
    readonly chatId?: bigint;
    readonly dryRun: boolean;
    readonly llm: boolean;
    readonly debug: boolean;
}

export interface SendTestPersonalReportResult {
    readonly outcome: 'sent' | 'dry_run' | 'failed' | 'no_calls';
    readonly parts: readonly string[];
    readonly messageIds: readonly bigint[];
    readonly failureReason: string | null;
    readonly llm?: readonly EmployeePhrasingDebug[];
}

const GROUP_CHAT_ERRORS = [
    GroupChatTransientError,
    GroupChatUnavailableError,
    GroupChatRejectedError,
    GroupChatPermanentError,
];

/**
 * Ручная проверка личного отчёта отдела: строит заново и шлёт в указанный или тестовый чат.
 * Ничего не сохраняет, повторов нет.
 */
@Injectable()
export class SendTestPersonalReportUseCase {
    constructor(
        private readonly build: BuildPersonalReportUseCase,
        private readonly messenger: GroupChatMessengerPort,
        private readonly settings: PersonalReportSettingsPort,
        private readonly logger: PinoLogger,
    ) {
        this.logger.setContext(SendTestPersonalReportUseCase.name);
    }

    async execute(input: SendTestPersonalReportInput): Promise<SendTestPersonalReportResult> {
        const { report, debug } = await this.build.execute({
            departmentId: input.departmentId,
            formedAt: input.formedAt,
            llm: input.llm,
        });
        const extra = input.debug ? { llm: debug } : {};
        const parts = report.parts;
        if (report.employees.length === 0) {
            return { outcome: 'no_calls', parts, messageIds: [], failureReason: null, ...extra };
        }
        if (input.dryRun) {
            return { outcome: 'dry_run', parts, messageIds: [], failureReason: null, ...extra };
        }
        if (!this.settings.isBotConfigured) {
            return {
                outcome: 'failed',
                parts,
                messageIds: [],
                failureReason: 'bot_not_configured',
                ...extra,
            };
        }

        const chatId = input.chatId ?? this.settings.testChatId;
        const messageIds: bigint[] = [];
        for (const html of parts) {
            try {
                const sent = await this.messenger.send({ chatId, html });
                messageIds.push(sent.messageId);
            } catch (error: unknown) {
                if (!GROUP_CHAT_ERRORS.some((type) => error instanceof type)) throw error;
                const cause = error as Error & { code?: string };
                this.logger.warn(
                    { departmentId: input.departmentId, chatId: chatId.toString(), err: error },
                    'Test personal report was not delivered',
                );
                return {
                    outcome: 'failed',
                    parts,
                    messageIds,
                    failureReason: `${cause.code ?? 'error'}: ${cause.message}`,
                    ...extra,
                };
            }
        }
        this.logger.info(
            { departmentId: input.departmentId, chatId: chatId.toString(), parts: parts.length },
            'Test personal report sent',
        );
        return { outcome: 'sent', parts, messageIds, failureReason: null, ...extra };
    }
}
