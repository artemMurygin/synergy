import { ApiProperty } from '@nestjs/swagger';
import type { DeletePersonalReportsResult } from '../../application/personal-report/delete-personal-reports.use-case';
import type { RecipientRow } from '../../application/personal-report/list-personal-report-recipients.use-case';
import type {
    PersonalRunOutcome,
    PersonalRunResult,
} from '../../application/personal-report/run-personal-reports.use-case';
import type { SendTestPersonalReportResult } from '../../application/personal-report/send-test-personal-report.use-case';

export class PersonalReportHeadResponse {
    @ApiProperty()
    readonly userId!: string;

    @ApiProperty()
    readonly fullName!: string;
}

export class PersonalReportUnlinkedResponse {
    @ApiProperty()
    readonly id!: string;

    @ApiProperty()
    readonly name!: string;

    @ApiProperty({ enum: ['no_email', 'email_not_in_calls'] })
    readonly reason!: 'no_email' | 'email_not_in_calls';
}

export class PersonalReportRecipientResponse {
    @ApiProperty()
    readonly departmentId: string;

    @ApiProperty()
    readonly departmentName: string;

    @ApiProperty({ type: PersonalReportHeadResponse, nullable: true })
    readonly head: PersonalReportHeadResponse | null;

    @ApiProperty({
        enum: ['ok', 'not_linked', 'notifications_off', 'head_inactive', 'bot_not_configured'],
    })
    readonly readiness: RecipientRow['readiness'];

    @ApiProperty({ description: 'Сотрудники отдела, связанные со звонками проекта' })
    readonly linkedCount: number;

    @ApiProperty({ type: [PersonalReportUnlinkedResponse] })
    readonly unlinked: PersonalReportUnlinkedResponse[];

    constructor(row: RecipientRow) {
        this.departmentId = row.departmentId;
        this.departmentName = row.departmentName;
        this.head = row.head === null ? null : { ...row.head };
        this.readiness = row.readiness;
        this.linkedCount = row.linkedCount;
        this.unlinked = row.unlinked.map((u) => ({ ...u }));
    }
}

export class TestPersonalReportResponse {
    @ApiProperty({ enum: ['sent', 'dry_run', 'failed', 'no_calls'] })
    readonly outcome: SendTestPersonalReportResult['outcome'];

    @ApiProperty({ type: [String], description: 'HTML частей сообщения (parse_mode=HTML)' })
    readonly parts: string[];

    @ApiProperty({ type: [String] })
    readonly messageIds: string[];

    @ApiProperty({ type: String, nullable: true })
    readonly failureReason: string | null;

    @ApiProperty({
        required: false,
        description: 'Вход и ответ LLM по сотрудникам (при debug=true)',
        type: 'array',
        items: { type: 'object', additionalProperties: true },
    })
    readonly llm?: SendTestPersonalReportResult['llm'];

    constructor(result: SendTestPersonalReportResult) {
        this.outcome = result.outcome;
        this.parts = [...result.parts];
        this.messageIds = result.messageIds.map((id) => id.toString());
        this.failureReason = result.failureReason;
        if (result.llm !== undefined) this.llm = result.llm;
    }
}

export class RunPersonalReportResponse {
    @ApiProperty()
    readonly departmentId: string;

    @ApiProperty({
        enum: [
            'sent',
            'already_handled',
            'skipped',
            'failed',
            'retry_later',
            'saved',
            'already_exists',
            'no_calls',
        ] satisfies PersonalRunOutcome[],
    })
    readonly outcome: PersonalRunOutcome;

    @ApiProperty({
        type: String,
        nullable: true,
        enum: ['pending', 'sending', 'sent', 'failed', 'skipped'],
        description: 'Статус записи отчёта за дату после запуска; null — записи нет',
    })
    readonly status: PersonalRunResult['status'];

    constructor(result: PersonalRunResult) {
        this.departmentId = result.departmentId;
        this.outcome = result.outcome;
        this.status = result.status;
    }
}

export class DeletePersonalReportsResponse {
    @ApiProperty({ example: '2026-12-08' })
    readonly from: string;

    @ApiProperty({ example: '2026-12-09' })
    readonly to: string;

    @ApiProperty({ example: 2, description: 'Сколько сохранённых отчётов удалено' })
    readonly deleted: number;

    constructor(result: DeletePersonalReportsResult) {
        this.from = result.from;
        this.to = result.to;
        this.deleted = result.deleted;
    }
}
