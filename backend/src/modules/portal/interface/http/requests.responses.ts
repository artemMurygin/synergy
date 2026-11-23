import { ApiProperty } from '@nestjs/swagger';
import type { Page, RequestAttachmentView, RequestView } from '../../application/request-view';
import type { AttachmentDownloadLink } from '../../domain/ports/request-attachment-files.port';
import { FREQUENCY_PERIODS, type FrequencyPeriod } from '../../domain/frequency';
import type { RequestStatusCode } from '../../domain/request-status-policy';

const UUID_EXAMPLE = '2cdc8ab1-6d50-49cc-ba14-54e4ac7ec231';

class FrequencyResponse {
    @ApiProperty({ example: 5 })
    readonly count!: number;

    @ApiProperty({ enum: FREQUENCY_PERIODS })
    readonly period!: FrequencyPeriod;
}

class RequestStatusResponse {
    @ApiProperty({
        example: 'under_review',
        description: 'new | under_review | rejected | статус навыка',
    })
    readonly code!: RequestStatusCode;

    @ApiProperty({ example: 'На рассмотрении' })
    readonly label!: string;
}

class AuthorResponse {
    @ApiProperty({ example: UUID_EXAMPLE })
    readonly id!: string;

    @ApiProperty({ example: 'anna' })
    readonly login!: string;

    @ApiProperty({
        example: 'Иванова Анна Петровна',
        description: 'Фамилия, имя, отчество; если не заполнены, логин',
    })
    readonly fullName!: string;
}

class ReviewerResponse {
    @ApiProperty({ example: UUID_EXAMPLE })
    readonly id!: string;

    @ApiProperty({ example: 'petrov' })
    readonly login!: string;

    @ApiProperty({ example: 'Петров Пётр', description: 'ФИО; если не заполнено, логин' })
    readonly fullName!: string;
}

class RequestSkillResponse {
    @ApiProperty({ example: UUID_EXAMPLE })
    readonly id!: string;

    @ApiProperty()
    readonly name!: string;

    @ApiProperty()
    readonly description!: string;
}

class PriorUsageResponse {
    @ApiProperty()
    readonly used!: boolean;

    @ApiProperty({ type: String, nullable: true })
    readonly details!: string | null;
}

class RequestAttachmentResponse {
    @ApiProperty({ example: UUID_EXAMPLE })
    readonly fileId: string;

    @ApiProperty({ example: 'акты.xlsx' })
    readonly name: string;

    @ApiProperty({ example: 'application/pdf' })
    readonly mediaType: string;

    @ApiProperty({ enum: ['document', 'image'] })
    readonly kind: 'document' | 'image';

    @ApiProperty({ example: 20480 })
    readonly sizeBytes: number;

    @ApiProperty({
        enum: ['active', 'deleted'],
        description: 'deleted: файл удалён, скачать нельзя',
    })
    readonly status: 'active' | 'deleted';

    constructor(view: RequestAttachmentView) {
        this.fileId = view.fileId;
        this.name = view.name;
        this.mediaType = view.mediaType;
        this.kind = view.kind;
        this.sizeBytes = view.sizeBytes;
        this.status = view.status;
    }
}

export class AttachmentLinkResponse {
    @ApiProperty({ example: 'https://api.example.com/files/2cdc8ab1/content?token=...' })
    readonly url: string;

    @ApiProperty({ example: '2026-11-06T10:05:00.000Z' })
    readonly expiresAt: string;

    constructor(link: AttachmentDownloadLink) {
        this.url = link.url;
        this.expiresAt = link.expiresAt.toISOString();
    }
}

export class RequestResponse {
    @ApiProperty({ example: UUID_EXAMPLE })
    readonly id: string;

    @ApiProperty()
    readonly title: string;

    @ApiProperty({ description: 'Описание текущего процесса' })
    readonly currentProcess: string;

    @ApiProperty({ type: String, nullable: true, description: 'null у старых заявок' })
    readonly desiredOutcome: string | null;

    @ApiProperty({ type: String, nullable: true, description: 'null у старых заявок' })
    readonly dataSources: string | null;

    @ApiProperty({ type: String, nullable: true, description: 'null у старых заявок' })
    readonly companyBenefit: string | null;

    @ApiProperty({ type: PriorUsageResponse, nullable: true, description: 'null у старых заявок' })
    readonly priorUsage: PriorUsageResponse | null;

    @ApiProperty({ type: [RequestAttachmentResponse], description: 'В порядке добавления' })
    readonly attachments: RequestAttachmentResponse[];

    @ApiProperty({ type: FrequencyResponse })
    readonly frequency: FrequencyResponse;

    @ApiProperty()
    readonly minutesPerRun: number;

    @ApiProperty()
    readonly peopleCount: number;

    @ApiProperty({ type: RequestStatusResponse, description: 'Статус для автора' })
    readonly status: RequestStatusResponse;

    @ApiProperty({ type: AuthorResponse })
    readonly author: AuthorResponse;

    @ApiProperty({ type: ReviewerResponse, nullable: true, description: 'Взявший в работу' })
    readonly reviewer: ReviewerResponse | null;

    @ApiProperty({ type: String, nullable: true, example: '2026-11-07T09:00:00.000Z' })
    readonly takenAt: string | null;

    @ApiProperty({ type: Number, nullable: true, description: 'Оценка в часах (у принятых)' })
    readonly effortHours: number | null;

    @ApiProperty({ type: String, nullable: true })
    readonly rejectReason: string | null;

    @ApiProperty({ type: RequestSkillResponse, nullable: true })
    readonly skill: RequestSkillResponse | null;

    @ApiProperty({ example: '2026-11-06T10:00:00.000Z' })
    readonly createdAt: string;

    constructor(view: RequestView) {
        this.id = view.id;
        this.title = view.title;
        this.currentProcess = view.currentProcess;
        this.desiredOutcome = view.desiredOutcome;
        this.dataSources = view.dataSources;
        this.companyBenefit = view.companyBenefit;
        this.priorUsage = view.priorUsage === null ? null : { ...view.priorUsage };
        this.attachments = view.attachments.map((a) => new RequestAttachmentResponse(a));
        this.frequency = { count: view.frequency.count, period: view.frequency.period };
        this.minutesPerRun = view.minutesPerRun;
        this.peopleCount = view.peopleCount;
        this.status = { code: view.status.code, label: view.status.label };
        this.author = { id: view.authorId, login: view.authorLogin, fullName: view.authorFullName };
        this.reviewer = view.reviewer === null ? null : { ...view.reviewer };
        this.takenAt = view.takenAt === null ? null : view.takenAt.toISOString();
        this.effortHours = view.effortHours;
        this.rejectReason = view.rejectReason;
        this.skill = view.skill === null ? null : { ...view.skill };
        this.createdAt = view.createdAt.toISOString();
    }
}

export class RequestListResponse {
    @ApiProperty({ type: [RequestResponse] })
    readonly items: RequestResponse[];

    @ApiProperty({ description: 'Всего записей по запросу' })
    readonly total: number;

    @ApiProperty()
    readonly limit: number;

    @ApiProperty()
    readonly page: number;

    constructor(result: Page<RequestView>, paging: { limit: number; page: number }) {
        this.items = result.items.map((view) => new RequestResponse(view));
        this.total = result.total;
        this.limit = paging.limit;
        this.page = paging.page;
    }
}
