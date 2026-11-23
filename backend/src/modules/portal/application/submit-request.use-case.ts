import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { TransactionRunnerPort } from '../../../database/postgres/transaction-runner.port';
import { DetailText } from '../domain/detail-text';
import { IdeaDetails } from '../domain/idea-details';
import { PriorUsage } from '../domain/prior-usage';
import { ProcessText } from '../domain/process-text';
import { RequestAttachmentFilesPort } from '../domain/ports/request-attachment-files.port';
import { RequestAttachments } from '../domain/request-attachments';
import { Frequency } from '../domain/frequency';
import { IdeaRequest } from '../domain/idea-request';
import { Clock } from '../domain/ports/clock.port';
import { RequestQuery } from '../domain/ports/request-query.port';
import { RequestRepository } from '../domain/ports/request-repository.port';
import { RequestTitle } from '../domain/request-title';
import type { RequestView } from './request-view';

export interface SubmitRequestInput {
    /** Автор берётся из токена контроллером, а не из тела запроса. */
    authorId: string;
    title: string;
    currentProcess: string;
    desiredOutcome: string;
    dataSources: string;
    companyBenefit: string;
    priorUsage: { used: boolean; details?: string };
    frequency: { count: number; period: string };
    minutesPerRun: number;
    peopleCount: number;
    /** Файлы, загруженные заранее через `files`; пусто или не задано - без вложений. */
    attachmentFileIds?: readonly string[];
}

@Injectable()
export class SubmitRequestUseCase {
    constructor(
        private readonly requests: RequestRepository,
        private readonly query: RequestQuery,
        private readonly attachmentFiles: RequestAttachmentFilesPort,
        private readonly transactions: TransactionRunnerPort,
        private readonly clock: Clock,
    ) {}

    async execute(input: SubmitRequestInput): Promise<RequestView> {
        const fileIds = input.attachmentFileIds ?? [];
        const request = IdeaRequest.create({
            id: randomUUID(),
            authorId: input.authorId,
            title: RequestTitle.of(input.title),
            currentProcess: ProcessText.of(input.currentProcess),
            details: IdeaDetails.of({
                desiredOutcome: ProcessText.of(input.desiredOutcome),
                dataSources: DetailText.of(input.dataSources),
                companyBenefit: DetailText.of(input.companyBenefit),
                priorUsage: PriorUsage.of(input.priorUsage),
            }),
            attachments: RequestAttachments.of(fileIds),
            frequency: Frequency.of(input.frequency.count, input.frequency.period),
            minutesPerRun: input.minutesPerRun,
            peopleCount: input.peopleCount,
            now: this.clock.now(),
        });
        request.validate();
        // Закрепление файлов и вставка заявки откатываются вместе.
        await this.transactions.run(async () => {
            if (fileIds.length > 0) await this.attachmentFiles.pin(input.authorId, fileIds);
            await this.requests.save(request);
        });
        return requireView(await this.query.findView(request.id), request.id);
    }
}

function requireView(view: RequestView | null, id: string): RequestView {
    if (view === null) throw new Error(`Request ${id} disappeared after save`);
    return view;
}
