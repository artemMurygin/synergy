import type { PinoLogger } from 'nestjs-pino';
import { describe, expect, it } from 'vitest';
import { ArgumentInvalidError } from '../../../../shared/errors';
import { SiteMonitorAccessDeniedError } from '../../application/errors';
import { RunAnalyticsQueryUseCase } from '../../application/run-analytics-query.use-case';
import { testSettings } from '../../application/test-doubles';
import { AnalyticsQueryError } from '../../domain/errors';
import {
    FakeAccess,
    FakeAnalyticsQuery,
    FakeSqlGuard,
    recordingLogger,
} from '../support/analytics-doubles';

const SQL = 'select count(*) from sm_days';

function setup(allowed = true): {
    guard: FakeSqlGuard;
    query: FakeAnalyticsQuery;
    logger: ReturnType<typeof recordingLogger>;
    useCase: RunAnalyticsQueryUseCase;
} {
    const guard = new FakeSqlGuard();
    const query = new FakeAnalyticsQuery();
    const logger = recordingLogger();
    const useCase = new RunAnalyticsQueryUseCase(
        new FakeAccess(allowed),
        guard,
        query,
        testSettings,
        logger as unknown as PinoLogger,
    );
    return { guard, query, logger, useCase };
}

describe('RunAnalyticsQueryUseCase', () => {
    it('без права не вызывает guard и запрос', async () => {
        const { guard, query, useCase } = setup(false);
        await expect(useCase.execute({ userId: 'u1', sql: SQL })).rejects.toBeInstanceOf(
            SiteMonitorAccessDeniedError,
        );
        expect(guard.checked).toHaveLength(0);
        expect(query.calls).toHaveLength(0);
    });

    it('слишком короткий SQL: ArgumentInvalidError, guard не вызывается', async () => {
        const { guard, useCase } = setup();
        await expect(useCase.execute({ userId: 'u1', sql: 'select 1' })).rejects.toBeInstanceOf(
            ArgumentInvalidError,
        );
        expect(guard.checked).toHaveLength(0);
    });

    it('проверяет guard и выполняет запрос с лимитами из настроек', async () => {
        const { guard, query, useCase } = setup();
        const result = await useCase.execute({ userId: 'u1', sql: `  ${SQL}  ` });
        expect(result).toBe(query.result);
        expect(guard.checked[0]?.text).toBe(SQL);
        expect(query.calls[0]?.sql.text).toBe(SQL);
        const a = testSettings.analytics;
        expect(query.calls[0]?.limits).toMatchObject({
            maxRows: a.queryMaxRows,
            timeoutMs: a.queryTimeoutMs,
            workMemMb: a.queryWorkMemMb,
            cellMaxChars: a.queryCellMaxChars,
        });
    });

    it('логирует итог без текста SQL', async () => {
        const { logger, query, useCase } = setup();
        query.result = { columns: ['n'], rows: [[1]], rowCount: 1, truncated: true };
        await useCase.execute({ userId: 'u1', sql: SQL });
        expect(logger.info).toHaveBeenCalledTimes(1);
        const [payload, message] = logger.info.mock.calls[0] as [Record<string, unknown>, string];
        expect(message).toBe('Analytics query finished');
        expect(payload).toMatchObject({
            userId: 'u1',
            sqlLengthChars: SQL.length,
            rowCount: 1,
            truncated: true,
        });
        expect(typeof payload.durationMs).toBe('number');
        expect(JSON.stringify(logger.info.mock.calls)).not.toContain('sm_days');
    });

    it('отказ guard: warn с reason, ошибка пробрасывается, запрос не выполняется', async () => {
        const { guard, query, logger, useCase } = setup();
        const error = new AnalyticsQueryError('rejected', 'недоступный объект: users');
        guard.failWith = error;
        await expect(useCase.execute({ userId: 'u1', sql: SQL })).rejects.toBe(error);
        expect(query.calls).toHaveLength(0);
        expect(logger.warn).toHaveBeenCalledWith(
            { reason: 'rejected' },
            'Analytics query rejected',
        );
        expect(logger.info).not.toHaveBeenCalled();
    });

    it('ошибка выполнения пробрасывается', async () => {
        const { query, logger, useCase } = setup();
        const error = new AnalyticsQueryError('timeout', 'превышено время запроса');
        query.failWith = error;
        await expect(useCase.execute({ userId: 'u1', sql: SQL })).rejects.toBe(error);
        expect(logger.warn).toHaveBeenCalledWith({ reason: 'timeout' }, 'Analytics query rejected');
    });
});
