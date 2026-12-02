import { beforeEach, describe, expect, it } from 'vitest';
import {
    findEmployees,
    findMetricCandidates,
    knownEmployeeKeys,
    lookupReference,
    METRIC_CANDIDATES_LIMIT,
} from './analytics-lookup.query';
import { describeWithAnalyticsDb } from './analytics-test-db';

describeWithAnalyticsDb('analytics lookup', (getDb) => {
    beforeEach(async () => {
        const db = getDb();
        await db.reset();
        await db.project({ projectId: 'p1', title: 'Проект Альфа' });
        await db.project({ projectId: 'p2', title: 'Проект Бета' });
        await db.exec(
            `UPDATE vocal_ai_projects SET connection_field1_title = 'Источник заявки',
                    connection_field_ai_title = 'Тема звонка' WHERE project_id = 'p1'`,
        );
        await db.metricGroup({ groupId: 5, projectId: 'p1', name: 'Работа с возражениями' });
        await db.metric({ metricId: 10, projectId: 'p1', title: 'Приветствие', groupId: 5 });
        await db.tag({
            tagId: 20,
            projectId: 'p1',
            title: 'Теплота клиента',
            values: [
                { tagValueId: 201, value: 'Горячий' },
                { tagValueId: 202, value: 'Холодный' },
            ],
        });
        await db.summaryType({ summaryTypeId: 30, projectId: 'p1', title: 'Краткое резюме' });

        await db.call({
            callId: 1,
            projectId: 'p1',
            manager: 'Смирнов Иван',
            managerExternalId: 'ivan@example.test',
        });
        await db.call({
            callId: 2,
            projectId: 'p2',
            manager: 'Смирнов Иван',
            managerExternalId: 'ivan@example.test',
        });
        await db.call({
            callId: 3,
            projectId: 'p1',
            manager: 'Смирнов Иван',
            managerExternalId: 'ivan2@example.test',
        });
        await db.call({
            callId: 4,
            projectId: 'p1',
            manager: 'Пётров Пётр',
            managerExternalId: null,
        });
        await db.call({
            callId: 5,
            projectId: 'p1',
            manager: 'Смирнова Анна',
            managerExternalId: 'anna@example.test',
        });
    });

    it('knownEmployeeKeys возвращает только ключи, встречающиеся в звонках', async () => {
        const pool = getDb().pool;
        expect(
            [
                ...(await knownEmployeeKeys(pool, [
                    'ivan@example.test',
                    'anna@example.test',
                    'ghost@example.test',
                    'name:петров петр',
                    'name:никто',
                ])),
            ].sort(),
        ).toEqual(['anna@example.test', 'ivan@example.test', 'name:петров петр']);
        expect(await knownEmployeeKeys(pool, ['ghost@example.test'])).toEqual([]);
        expect(await knownEmployeeKeys(pool, [])).toEqual([]);
    });

    it('значение тега по части слова', async () => {
        const items = await lookupReference(getDb().pool, 'tag', 'горяч', undefined, 20);
        expect(items).toEqual([
            expect.objectContaining({ id: '201', name: 'Горячий', kind: 'tag' }),
        ]);
        expect(items[0]?.extra).toEqual(
            expect.objectContaining({ tagId: 20, tag: 'Теплота клиента' }),
        );
    });

    it('метрика, группа, саммари, поле, проект; фильтр по projectId', async () => {
        const pool = getDb().pool;
        expect(
            (await lookupReference(pool, 'metric_group', 'возражен', undefined, 20))[0]?.id,
        ).toBe('5');
        expect((await lookupReference(pool, 'summary_type', 'резюме', undefined, 20))[0]?.id).toBe(
            '30',
        );
        const fields = await lookupReference(pool, 'field', 'тема', undefined, 20);
        expect(fields).toEqual([expect.objectContaining({ id: 'fieldAi', name: 'Тема звонка' })]);
        expect(
            (await lookupReference(pool, 'project', 'бета', undefined, 20)).map((i) => i.id),
        ).toEqual(['p2']);
    });

    describe('findMetricCandidates', () => {
        beforeEach(async () => {
            const db = getDb();
            await db.metric({ metricId: 11, projectId: 'p1', title: 'Продажа ЦИ', groupId: 5 });
            await db.metric({ metricId: 12, projectId: 'p2', title: '[OLD] Продажа ЦИ' });
            await db.metric({ metricId: 13, projectId: 'p1', title: 'Озвучивание цены' });
            for (const callId of [1, 3, 5]) {
                await db.metricScore({ callId, metricId: 11, scoreValue: 5, maxScore: 10 });
            }
            await db.metricScore({ callId: 2, metricId: 12, scoreValue: 5, maxScore: 10 });
        });

        it('считает оценки, отдаёт проект и группу; ё=е и регистр не важны', async () => {
            const res = await findMetricCandidates(
                getDb().pool,
                'ПРОДАЖА ци',
                undefined,
                'all',
                50,
            );
            expect(res).toEqual([
                {
                    metricId: '11',
                    title: 'Продажа ЦИ',
                    projectId: 'p1',
                    projectTitle: 'Проект Альфа',
                    groupId: '5',
                    scores: 3,
                },
                expect.objectContaining({ metricId: '12', scores: 1, groupId: null }),
            ]);
        });

        it('all требует все слова, any - любое; совпадение по id', async () => {
            const pool = getDb().pool;
            expect(
                await findMetricCandidates(pool, 'озвучивание ци', undefined, 'all', 50),
            ).toEqual([]);
            const any = await findMetricCandidates(pool, 'озвучивание ци', undefined, 'any', 50);
            expect(any.map((m) => m.metricId).sort()).toEqual(['11', '12', '13']);
            const byId = await findMetricCandidates(pool, '13', undefined, 'all', 50);
            expect(byId.map((m) => m.metricId)).toEqual(['13']);
        });

        it('экранирует % и _ в запросе', async () => {
            expect(await findMetricCandidates(getDb().pool, '%', undefined, 'all', 50)).toEqual([]);
        });

        it('фильтр projectId', async () => {
            const res = await findMetricCandidates(getDb().pool, 'ци', 'p2', 'all', 50);
            expect(res.map((m) => m.metricId)).toEqual(['12']);
            expect(await findMetricCandidates(getDb().pool, 'приветств', 'p2', 'all', 50)).toEqual(
                [],
            );
        });

        it('при переполнении окна сначала отдаёт метрики с оценками', async () => {
            const db = getDb();
            await db.exec(
                `INSERT INTO vocal_ai_metrics (metric_id, project_id, title, min_score, max_score)
                 SELECT 1000 + g, 'p1', 'Шумная ЦИ ' || g, 0, 10
                 FROM generate_series(1, ${String(METRIC_CANDIDATES_LIMIT + 20)}) g`,
            );
            const res = await findMetricCandidates(
                db.pool,
                'ци',
                undefined,
                'all',
                METRIC_CANDIDATES_LIMIT,
            );
            expect(res).toHaveLength(METRIC_CANDIDATES_LIMIT);
            expect(res.slice(0, 2).map((m) => m.metricId)).toEqual(['11', '12']);
        });
    });

    it('limit ограничивает число записей', async () => {
        expect(await lookupReference(getDb().pool, 'project', 'проект', undefined, 1)).toHaveLength(
            1,
        );
    });

    it('сотрудник по части ФИО: все подходящие, с managerId, проектами и числом звонков', async () => {
        const found = await findEmployees(getDb().pool, 'смирн', 20);
        expect(found.map((e) => e.key).sort()).toEqual([
            'anna@example.test',
            'ivan2@example.test',
            'ivan@example.test',
        ]);
        const ivan = found.find((e) => e.key === 'ivan@example.test');
        expect(ivan).toEqual({
            key: 'ivan@example.test',
            fullName: 'Смирнов Иван',
            managerId: 'ivan@example.test',
            projects: ['Проект Альфа', 'Проект Бета'],
            calls: 2,
        });
    });

    it('точное совпадение без регистра и ё/е имеет приоритет; тёзки - отдельные кандидаты', async () => {
        const exact = await findEmployees(getDb().pool, 'СМИРНОВ иван', 20);
        expect(exact.map((e) => e.key).sort()).toEqual(['ivan2@example.test', 'ivan@example.test']);
        const yo = await findEmployees(getDb().pool, 'петров петр', 20);
        expect(yo).toEqual([
            expect.objectContaining({ key: 'name:петров петр', managerId: null, calls: 1 }),
        ]);
    });

    it('все токены ILIKE, любой порядок; спецсимволы экранируются; limit', async () => {
        expect((await findEmployees(getDb().pool, 'иван смирн', 20)).length).toBe(2);
        expect(await findEmployees(getDb().pool, '%', 20)).toEqual([]);
        expect(await findEmployees(getDb().pool, 'смирн', 1)).toHaveLength(1);
    });
});
