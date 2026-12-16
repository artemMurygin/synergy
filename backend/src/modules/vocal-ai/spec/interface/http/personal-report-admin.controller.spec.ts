import { describe, expect, it, vi } from 'vitest';
import type { DeletePersonalReportsUseCase } from '../../../application/personal-report/delete-personal-reports.use-case';
import type { ListPersonalReportRecipientsUseCase } from '../../../application/personal-report/list-personal-report-recipients.use-case';
import type { RunPersonalReportsUseCase } from '../../../application/personal-report/run-personal-reports.use-case';
import type { SendTestPersonalReportUseCase } from '../../../application/personal-report/send-test-personal-report.use-case';
import { PersonalReportAdminController } from '../../../interface/http/personal-report-admin.controller';

const NOW = new Date('2026-12-10T10:00:00Z');

function setup(): {
    controller: PersonalReportAdminController;
    sendTest: { execute: ReturnType<typeof vi.fn> };
    run: { execute: ReturnType<typeof vi.fn> };
    remove: { execute: ReturnType<typeof vi.fn> };
    list: { execute: ReturnType<typeof vi.fn> };
} {
    const sendTest = { execute: vi.fn() };
    const run = { execute: vi.fn() };
    const remove = { execute: vi.fn() };
    const list = { execute: vi.fn() };
    const controller = new PersonalReportAdminController(
        sendTest as unknown as SendTestPersonalReportUseCase,
        run as unknown as RunPersonalReportsUseCase,
        remove as unknown as DeletePersonalReportsUseCase,
        list as unknown as ListPersonalReportRecipientsUseCase,
        { now: () => NOW },
    );
    return { controller, sendTest, run, remove, list };
}

describe('PersonalReportAdminController', () => {
    it('recipients отдаёт строки отдела', async () => {
        const { controller, list } = setup();
        list.execute.mockResolvedValue([
            {
                departmentId: 'd1',
                departmentName: 'Продажи',
                head: { userId: 'u1', fullName: 'Иванов' },
                readiness: 'not_linked',
                linkedCount: 2,
                unlinked: [{ id: 'u2', name: 'Петров', reason: 'no_email' }],
            },
        ]);

        const response = await controller.recipients();

        expect(response).toHaveLength(1);
        expect(response[0]).toMatchObject({ departmentId: 'd1', readiness: 'not_linked' });
    });

    it('send-test: дата формирования по date, messageIds строками', async () => {
        const { controller, sendTest } = setup();
        sendTest.execute.mockResolvedValue({
            outcome: 'sent',
            parts: ['<b>x</b>'],
            messageIds: [7n],
            failureReason: null,
        });

        const response = await controller.sendTest({
            departmentId: 'd1',
            date: '2026-12-10',
            chatId: -100n,
            dryRun: false,
            llm: true,
            debug: false,
        });

        expect(sendTest.execute).toHaveBeenCalledWith({
            departmentId: 'd1',
            formedAt: new Date('2026-12-10T09:00:00+03:00'),
            chatId: -100n,
            dryRun: false,
            llm: true,
            debug: false,
        });
        expect(response).toMatchObject({ outcome: 'sent', messageIds: ['7'], parts: ['<b>x</b>'] });
    });

    it('send-test без даты берёт текущий момент', async () => {
        const { controller, sendTest } = setup();
        sendTest.execute.mockResolvedValue({
            outcome: 'no_calls',
            parts: [],
            messageIds: [],
            failureReason: null,
        });

        await controller.sendTest({
            departmentId: 'd1',
            chatId: undefined,
            dryRun: true,
            llm: false,
            debug: false,
        });

        expect(sendTest.execute).toHaveBeenCalledWith(
            expect.objectContaining({ formedAt: NOW, dryRun: true, llm: false }),
        );
    });

    it('run: момент по at, список отделов передаётся', async () => {
        const { controller, run } = setup();
        run.execute.mockResolvedValue([
            { departmentId: 'd1', outcome: 'saved', status: 'skipped' },
        ]);

        const response = await controller.run({
            at: '2026-12-10T12:00:00+03:00',
            send: false,
            departmentIds: ['d1'],
        });

        expect(run.execute).toHaveBeenCalledWith({
            formedAt: new Date('2026-12-10T12:00:00+03:00'),
            send: false,
            departmentIds: ['d1'],
        });
        expect(response).toEqual([{ departmentId: 'd1', outcome: 'saved', status: 'skipped' }]);
    });

    it('delete: передаёт интервал и отдел', async () => {
        const { controller, remove } = setup();
        remove.execute.mockResolvedValue({ from: '2026-12-08', to: '2026-12-09', deleted: 2 });

        const response = await controller.deleteStored({
            from: '2026-12-08',
            to: '2026-12-09',
            departmentId: 'd1',
        });

        expect(remove.execute).toHaveBeenCalledWith({
            from: '2026-12-08',
            to: '2026-12-09',
            departmentId: 'd1',
        });
        expect(response).toEqual({ from: '2026-12-08', to: '2026-12-09', deleted: 2 });
    });
});
