import { Injectable } from '@nestjs/common';
import { PostSystemMessagePort } from '../../../assistant/contracts/post-system-message.port';
import type { ScreeningTopic } from '../../../assistant/contracts/system-message.command';
import { formatScreeningSummary } from '../../domain/format-screening-summary';
import { ScreeningNotifierPort } from '../../domain/ports/screening-notifier.port';
import { type ResumeEvaluation } from '../../domain/resume-evaluation';
import { type Screening } from '../../domain/screening';

const TOPICS = {
    completed: 'resume-screening.completed',
    failed: 'resume-screening.failed',
    cancelled: 'resume-screening.cancelled',
} as const satisfies Record<string, ScreeningTopic>;

/** Итоговое сообщение задачи в чат через контракт модуля `assistant`; повтор с тем же ключом ничего не добавляет. */
@Injectable()
export class SystemMessageScreeningNotifier extends ScreeningNotifierPort {
    constructor(private readonly postSystemMessage: PostSystemMessagePort) {
        super();
    }

    async finished(screening: Screening, top: ResumeEvaluation[]): Promise<void> {
        const status = screening.status;
        if (status !== 'completed' && status !== 'failed' && status !== 'cancelled') {
            throw new Error(
                `Задача №${String(screening.number)} не завершена: итог отправлять рано`,
            );
        }
        await this.postSystemMessage.request({
            sessionId: screening.sessionId,
            ownerId: screening.ownerId,
            topic: TOPICS[status],
            dedupKey: `screening:${screening.id}:${status}`,
            subject: {
                screeningId: screening.id,
                title: `№${String(screening.number)} ${screening.plan.title}`,
            },
            text: formatScreeningSummary(screening, top),
            attachments: [],
        });
    }
}
