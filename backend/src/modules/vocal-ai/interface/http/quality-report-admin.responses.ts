import { ApiProperty } from '@nestjs/swagger';
import type { RunQualityReportResult } from '../../application/quality-report/run-quality-report.use-case';
import type { SendTestQualityReportResult } from '../../application/quality-report/send-test-quality-report.use-case';

export class TestQualityReportResponse {
    @ApiProperty({ enum: ['sent', 'dry_run', 'failed', 'no_calls'] })
    readonly outcome: SendTestQualityReportResult['outcome'];

    @ApiProperty({ example: '2026-12-08' })
    readonly reportDate: string;

    @ApiProperty({ type: String, nullable: true, example: '-5435298211' })
    readonly chatId: string | null;

    @ApiProperty({ type: String, nullable: true, description: 'HTML сообщения (parse_mode=HTML)' })
    readonly html: string | null;

    @ApiProperty({ type: String, nullable: true })
    readonly messageId: string | null;

    @ApiProperty({
        type: String,
        nullable: true,
        example: 'GROUP_CHAT_UNAVAILABLE: bot is not a member of the chat',
    })
    readonly failureReason: string | null;

    constructor(result: SendTestQualityReportResult) {
        this.outcome = result.outcome;
        this.reportDate = result.reportDate;
        if (result.outcome === 'no_calls') {
            this.chatId = null;
            this.html = null;
            this.messageId = null;
            this.failureReason = null;
            return;
        }
        this.chatId = result.chatId?.toString() ?? null;
        this.html = result.html;
        this.messageId = result.messageId?.toString() ?? null;
        this.failureReason = result.failureReason;
    }
}

export class RunQualityReportResponse {
    @ApiProperty({
        enum: [
            'saved',
            'already_exists',
            'no_calls',
            'sent',
            'already_handled',
            'skipped',
            'failed',
            'retry_later',
        ],
    })
    readonly outcome: RunQualityReportResult['outcome'];

    @ApiProperty({ example: '2026-12-08' })
    readonly reportDate: string;

    @ApiProperty({
        type: String,
        nullable: true,
        enum: ['pending', 'sending', 'sent', 'failed', 'skipped'],
        description: 'Статус записи отчёта за дату после запуска; null — записи нет',
    })
    readonly status: RunQualityReportResult['status'];

    constructor(result: RunQualityReportResult) {
        this.outcome = result.outcome;
        this.reportDate = result.reportDate;
        this.status = result.status;
    }
}

export class DeleteQualityReportsResponse {
    @ApiProperty({ example: '2026-12-08' })
    readonly from: string;

    @ApiProperty({ example: '2026-12-09' })
    readonly to: string;

    @ApiProperty({ example: 2, description: 'Сколько сохранённых отчётов удалено' })
    readonly deleted: number;

    constructor(result: { fromDate: string; toDate: string; deleted: number }) {
        this.from = result.fromDate;
        this.to = result.toDate;
        this.deleted = result.deleted;
    }
}
