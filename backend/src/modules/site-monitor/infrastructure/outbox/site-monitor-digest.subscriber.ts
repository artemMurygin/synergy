import { Injectable } from '@nestjs/common';
import type { DomainEvent } from '../../../../shared/ddd';
import { BaseError } from '../../../../shared/errors';
import type { EventSubscriber } from '../../../../shared/outbox/application/domain-event-registry';
import { SendDailyDigestUseCase } from '../../application/send-daily-digest.use-case';
import { SiteMonitorRunPublishedEvent } from '../../contracts/run-published.event';

export const SITE_MONITOR_DIGEST_SUBSCRIBER = 'site-monitor.send-daily-digest';

export class UnexpectedSiteMonitorEventError extends BaseError {
    readonly code = 'SITE_MONITOR_UNEXPECTED_EVENT';
}

/**
 * Сводка в Telegram после первой публикации дня. Повторная публикация ничего не отправляет;
 * ошибки доставки (`RetryLater` / `Permanent`) уходят в outbox как есть. Нетранзакционный:
 * сбой отправки не влияет на публикацию отчёта.
 */
@Injectable()
export class SiteMonitorDigestSubscriber implements EventSubscriber {
    readonly name = SITE_MONITOR_DIGEST_SUBSCRIBER;

    readonly isTransactional = false;

    constructor(private readonly sendDigest: SendDailyDigestUseCase) {}

    async handle(event: DomainEvent): Promise<void> {
        if (!(event instanceof SiteMonitorRunPublishedEvent)) {
            throw new UnexpectedSiteMonitorEventError(
                'Subscriber expects SiteMonitorRunPublishedEvent',
                undefined,
                { eventClass: event.constructor.name },
            );
        }
        if (!event.firstPublication) return;
        await this.sendDigest.execute({ runId: event.runId, date: event.date });
    }
}
