import { sql } from 'slonik';
import { z } from 'zod';
import { beforeEach, describe, expect, it } from 'vitest';
import { tagSharesMayExceed100 } from './analytics-sql-catalog';
import { runCatalogQuery, type CatalogRow } from './analytics-sql-catalog.test-support';
import { describeWithAnalyticsDb } from './analytics-test-db';

describeWithAnalyticsDb('AnalyticsSqlCatalog: измерения', (getDb) => {
    beforeEach(async () => {
        await getDb().reset();
        await getDb().project({ projectId: 'P1', title: 'Проект один' });
    });

    const byKey = (rows: CatalogRow[]): Record<string, CatalogRow | undefined> =>
        Object.fromEntries(rows.map((r) => [String(r.key), r]));

    it('сотрудник: один ключ по email без регистра, ё/е в имени без email', async () => {
        const db = getDb();
        await db.call({
            callId: 1,
            projectId: 'P1',
            managerExternalId: 'A@Example.test',
            manager: 'Алёна',
        });
        await db.call({
            callId: 2,
            projectId: 'P1',
            managerExternalId: 'a@example.test',
            manager: 'Алена',
        });
        await db.call({ callId: 3, projectId: 'P1', managerExternalId: null, manager: 'Алёна Т' });
        await db.call({ callId: 4, projectId: 'P1', managerExternalId: ' ', manager: 'алена т' });
        const rows = await runCatalogQuery(db.pool, { dimension: 'employee', measures: ['calls'] });
        const map = byKey(rows);
        expect(Object.keys(map).sort()).toEqual(['a@example.test', 'name:алена т']);
        expect(Number(map['a@example.test']?.calls)).toBe(2);
        expect(Number(map['name:алена т']?.calls)).toBe(2);
    });

    it('проект, тип звонка, поля field1 и fieldAi', async () => {
        const db = getDb();
        await db.call({
            callId: 1,
            projectId: 'P1',
            callType: 'incoming',
            field1: 'x',
            fieldAi: 'ai1',
        });
        await db.call({
            callId: 2,
            projectId: 'P1',
            callType: 'outgoing',
            field1: null,
            fieldAi: 'ai1',
        });
        const project = await runCatalogQuery(db.pool, {
            dimension: 'project',
            measures: ['calls'],
        });
        expect(project[0]?.label).toBe('Проект один');
        const type = byKey(
            await runCatalogQuery(db.pool, { dimension: 'call_type', measures: ['calls'] }),
        );
        expect(Number(type.incoming?.calls)).toBe(1);
        const f1 = byKey(
            await runCatalogQuery(db.pool, { dimension: 'field1', measures: ['calls'] }),
        );
        expect(f1.x?.label).toBe('x');
        expect(f1.null?.label).toBe('Не указано');
        const ai = await runCatalogQuery(db.pool, { dimension: 'fieldAi', measures: ['calls'] });
        expect(Number(ai[0]?.calls)).toBe(2);
    });

    it('время: граница дня, недели и месяца по Москве', async () => {
        const db = getDb();
        // 23:59:59 МСК 10 марта и 00:00:00 МСК 11 марта 2026
        await db.call({
            callId: 1,
            projectId: 'P1',
            callCreatedAt: new Date('2026-03-10T20:59:59Z'),
        });
        await db.call({
            callId: 2,
            projectId: 'P1',
            callCreatedAt: new Date('2026-03-10T21:00:00Z'),
        });
        // 00:00 МСК 1 марта (понедельник-воскресенье: 1 марта 2026 - воскресенье)
        await db.call({
            callId: 3,
            projectId: 'P1',
            callCreatedAt: new Date('2026-02-28T21:00:00Z'),
        });
        await db.call({
            callId: 4,
            projectId: 'P1',
            callCreatedAt: new Date('2026-02-28T20:59:59Z'),
        });
        const days = byKey(
            await runCatalogQuery(db.pool, { dimension: 'day', measures: ['calls'] }),
        );
        expect(Number(days['2026-03-10 00:00:00']?.calls)).toBe(1);
        expect(Number(days['2026-03-11 00:00:00']?.calls)).toBe(1);
        expect(days['2026-03-11 00:00:00']?.label).toBe('2026-03-11');
        const months = byKey(
            await runCatalogQuery(db.pool, { dimension: 'month', measures: ['calls'] }),
        );
        expect(Number(months['2026-03-01 00:00:00']?.calls)).toBe(3);
        expect(Number(months['2026-02-01 00:00:00']?.calls)).toBe(1);
        const weeks = byKey(
            await runCatalogQuery(db.pool, { dimension: 'week', measures: ['calls'] }),
        );
        // 1 марта (вс) относится к неделе с понедельника 23 февраля; 2 марта... 10 марта - к неделе 9 марта
        expect(Number(weeks['2026-02-23 00:00:00']?.calls)).toBe(2);
    });

    it('время: дата периода выбирается (completed / scored)', async () => {
        const db = getDb();
        await db.call({
            callId: 1,
            projectId: 'P1',
            callCreatedAt: new Date('2026-03-10T10:00:00Z'),
            callCompletedAt: new Date('2026-03-12T10:00:00Z'),
            scoredAt: new Date('2026-03-14T10:00:00Z'),
        });
        const completed = await runCatalogQuery(db.pool, {
            dimension: 'day',
            measures: ['calls'],
            ctx: { periodBasis: 'completed' },
        });
        expect(completed[0]?.label).toBe('2026-03-12');
        const scored = await runCatalogQuery(db.pool, {
            dimension: 'day',
            measures: ['calls'],
            ctx: { periodBasis: 'scored' },
        });
        expect(scored[0]?.label).toBe('2026-03-14');
    });

    it('метрика и группа метрик', async () => {
        const db = getDb();
        await db.metricGroup({ groupId: 7, projectId: 'P1', name: 'Группа семь' });
        await db.metric({ metricId: 1, projectId: 'P1', groupId: 7, title: 'М1' });
        await db.metric({ metricId: 2, projectId: 'P1', groupId: null, title: 'М2' });
        await db.call({ callId: 1, projectId: 'P1' });
        await db.metricScore({ callId: 1, metricId: 1, scoreValue: 10, maxScore: 10 });
        await db.metricScore({ callId: 1, metricId: 2, scoreValue: 5, maxScore: 10 });
        const metrics = byKey(
            await runCatalogQuery(db.pool, { dimension: 'metric', measures: ['calls'] }),
        );
        expect(metrics['1']?.label).toBe('М1');
        expect(metrics['2']?.label).toBe('М2');
        const groups = byKey(
            await runCatalogQuery(db.pool, {
                dimension: 'metric_group',
                measures: ['calls', 'metric_avg_pct'],
            }),
        );
        expect(groups['7']?.label).toBe('Группа семь');
        expect(groups.null?.label).toBe('Не указано');
        expect(groups['7']?.metric_avg_pct).toBeCloseTo(100, 5);
    });

    it('отдел через unnest: сотрудник без сопоставления -> «без отдела» (NULL)', async () => {
        const db = getDb();
        await db.call({ callId: 1, projectId: 'P1', managerExternalId: 'a@example.test' });
        await db.call({ callId: 2, projectId: 'P1', managerExternalId: 'b@example.test' });
        await db.call({ callId: 3, projectId: 'P1', managerExternalId: 'c@example.test' });
        await db.call({
            callId: 4,
            projectId: 'P1',
            managerExternalId: null,
            manager: 'Без Почты',
        });
        const rows = await runCatalogQuery(db.pool, {
            dimension: 'department',
            measures: ['calls'],
            ctx: {
                org: { emails: ['a@example.test', 'b@example.test'], departmentIds: ['D1', 'D1'] },
            },
        });
        const map = byKey(rows);
        expect(Number(map.D1?.calls)).toBe(2);
        expect(Number(map.null?.calls)).toBe(2);
        expect(map.null?.label).toBe('Без отдела');
    });

    it('отдел: пустая оргструктура - все звонки «без отдела»', async () => {
        const db = getDb();
        await db.call({ callId: 1, projectId: 'P1' });
        const rows = await runCatalogQuery(db.pool, {
            dimension: 'department',
            measures: ['calls'],
            ctx: { org: { emails: [], departmentIds: [] } },
        });
        expect(rows).toHaveLength(1);
        expect(rows[0]?.key).toBeNull();
    });

    describe('тег', () => {
        beforeEach(async () => {
            const db = getDb();
            await db.tag({
                tagId: 5,
                projectId: 'P1',
                title: 'Тема',
                values: [
                    { tagValueId: 51, value: 'Цена' },
                    { tagValueId: 52, value: 'Сроки' },
                ],
            });
            await db.tag({
                tagId: 6,
                projectId: 'P1',
                values: [{ tagValueId: 61, value: 'Другой' }],
            });
            await db.call({ callId: 1, projectId: 'P1' });
            await db.call({ callId: 2, projectId: 'P1' });
            await db.callTag(1, 51);
            await db.callTag(1, 52);
            await db.callTag(1, 61);
        });

        it('строки по значениям тега плюс «нет значения»; доля от звонков группы', async () => {
            const rows = await runCatalogQuery(getDb().pool, {
                dimension: 'tag',
                measures: ['calls', 'tag_share'],
                ctx: { tagId: 5 },
                measureCtx: { groupCalls: sql.fragment`(SELECT count(*) FROM vocal_ai_calls)` },
            });
            const map = byKey(rows);
            expect(Object.keys(map).sort()).toEqual(['51', '52', 'null']);
            expect(map['51']?.label).toBe('Цена');
            expect(map.null?.label).toBe('Нет значения');
            expect(Number(map['51']?.calls)).toBe(1);
            expect(map['51']?.tag_share).toBeCloseTo(50, 5);
            expect(map['52']?.tag_share).toBeCloseTo(50, 5);
            // звонок без значения: в строке «нет значения» tag_share не считается значением
            expect(Number(map.null?.calls)).toBe(1);
            expect(map.null?.tag_share).toBe(0);
        });

        it('у тега множественного выбора сумма долей может превышать 100%', async () => {
            const db = getDb();
            const probe = sql.type(z.object({ v: z.boolean() }));
            const multi = await db.pool.one(probe`SELECT ${tagSharesMayExceed100(5)} AS v`);
            expect(multi.v).toBe(true);
            const single = await db.pool.one(probe`SELECT ${tagSharesMayExceed100(6)} AS v`);
            expect(single.v).toBe(false);
        });
    });

    it('измерение tag без tagId и department без оргструктуры отклоняются', async () => {
        await expect(
            runCatalogQuery(getDb().pool, { dimension: 'tag', measures: ['calls'] }),
        ).rejects.toThrow();
        await expect(
            runCatalogQuery(getDb().pool, { dimension: 'department', measures: ['calls'] }),
        ).rejects.toThrow();
    });
});
