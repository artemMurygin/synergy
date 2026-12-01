import { beforeEach, expect, it } from 'vitest';
import { findEmployees, knownEmployeeKeys, lookupReference } from './analytics-lookup.query';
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
        expect((await lookupReference(pool, 'metric', 'приветств', undefined, 20))[0]).toEqual(
            expect.objectContaining({ id: '10', name: 'Приветствие' }),
        );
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
        expect(await lookupReference(pool, 'metric', 'приветств', 'p2', 20)).toEqual([]);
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
