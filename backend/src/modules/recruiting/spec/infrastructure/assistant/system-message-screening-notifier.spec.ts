import { describe, expect, it } from 'vitest';
import type { PostSystemMessagePort } from '../../../../assistant/contracts/post-system-message.port';
import type { SystemMessageCommand } from '../../../../assistant/contracts/system-message.command';
import { formatScreeningSummary } from '../../../domain/format-screening-summary';
import { SystemMessageScreeningNotifier } from '../../../infrastructure/assistant/system-message-screening-notifier';
import { makeScreening } from '../../support/screening-fixtures';

const NOW = new Date('2026-12-09T11:00:00Z');

function setup(): { notifier: SystemMessageScreeningNotifier; sent: SystemMessageCommand[] } {
    const sent: SystemMessageCommand[] = [];
    const port: PostSystemMessagePort = {
        request: (command) => {
            sent.push(command);
            return Promise.resolve();
        },
    };
    return { notifier: new SystemMessageScreeningNotifier(port), sent };
}

describe('SystemMessageScreeningNotifier', () => {
    it('completed: тема, dedupKey, subject и текст от formatScreeningSummary', async () => {
        const { notifier, sent } = setup();
        const screening = makeScreening({ id: 's1', number: 42, ownerId: 'u1' });
        screening.start(NOW);
        screening.finish({ kind: 'completed', reason: 'exhausted' }, NOW);

        await notifier.finished(screening, []);

        expect(sent).toEqual([
            {
                sessionId: 'c1',
                ownerId: 'u1',
                topic: 'resume-screening.completed',
                dedupKey: 'screening:s1:completed',
                subject: { screeningId: 's1', title: '№42 Менеджеры ВЭД' },
                text: formatScreeningSummary(screening, []),
                attachments: [],
            },
        ]);
    });

    it('failed: тема failed и ключ с статусом', async () => {
        const { notifier, sent } = setup();
        const screening = makeScreening({ id: 's2' });
        screening.fail('internal', NOW);

        await notifier.finished(screening, []);

        expect(sent[0]).toMatchObject({
            topic: 'resume-screening.failed',
            dedupKey: 'screening:s2:failed',
        });
        expect(sent[0]?.text).toContain('Что делать');
    });

    it('cancelled: тема cancelled', async () => {
        const { notifier, sent } = setup();
        const screening = makeScreening({ id: 's3' });
        screening.start(NOW);
        screening.requestCancel(NOW);
        screening.finish({ kind: 'cancelled' }, NOW);

        await notifier.finished(screening, []);

        expect(sent[0]).toMatchObject({
            topic: 'resume-screening.cancelled',
            dedupKey: 'screening:s3:cancelled',
        });
    });

    it('незавершённая задача: сообщение не отправляется', async () => {
        const { notifier, sent } = setup();
        await expect(notifier.finished(makeScreening(), [])).rejects.toThrow();
        expect(sent).toHaveLength(0);
    });
});
