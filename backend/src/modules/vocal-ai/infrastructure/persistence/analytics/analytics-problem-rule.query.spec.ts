import { beforeEach, expect, it } from 'vitest';
import { CallFilter } from '../../../domain/analytics/call-filter.value-object';
import { unsupportedProblemRuleProjects } from './analytics-problem-rule.query';
import { describeWithAnalyticsDb } from './analytics-test-db';

describeWithAnalyticsDb('unsupportedProblemRuleProjects', (getDb) => {
    beforeEach(async () => {
        const db = getDb();
        await db.reset();
        await db.project({ projectId: 'ok', title: 'Поддержанное правило' });
        await db.project({
            projectId: 'above',
            title: 'Выше порога',
            problemCallMode: 'SCORE_ABOVE',
            problemCallThreshold: 50,
            problemCallUnit: 'PERCENT',
        });
        await db.project({
            projectId: 'abs',
            title: 'Абсолютный порог',
            problemCallMode: 'SCORE_BELOW',
            problemCallThreshold: 5,
            problemCallUnit: 'ABSOLUTE',
        });
        await db.project({
            projectId: 'nothreshold',
            title: 'Без порога',
            problemCallMode: 'SCORE_BELOW',
            problemCallThreshold: null,
            problemCallUnit: 'PERCENT',
        });
        await db.project({
            projectId: 'norule',
            title: 'Без правила',
            problemCallMode: null,
        });
        await db.project({ projectId: 'unused', problemCallMode: 'SCORE_ABOVE' });
        for (const [callId, projectId] of [
            [1, 'ok'],
            [2, 'above'],
            [3, 'abs'],
            [4, 'nothreshold'],
            [5, 'norule'],
            [6, 'above'],
        ] as const) {
            await db.call({ callId, projectId, totalScore: 50, maxScore: 100 });
        }
    });

    it('перечисляет проекты набора звонков с неподдержанным правилом', async () => {
        const result = await unsupportedProblemRuleProjects(getDb().pool, CallFilter.create({}));
        expect(result).toEqual([
            { projectId: 'above', title: 'Выше порога' },
            { projectId: 'abs', title: 'Абсолютный порог' },
            { projectId: 'norule', title: 'Без правила' },
            { projectId: 'nothreshold', title: 'Без порога' },
        ]);
    });

    it('учитывает фильтр: проекты без подходящих звонков не попадают', async () => {
        const result = await unsupportedProblemRuleProjects(
            getDb().pool,
            CallFilter.create({ projectIds: ['ok', 'above'] }),
        );
        expect(result).toEqual([{ projectId: 'above', title: 'Выше порога' }]);
    });

    it('пусто, если все проекты набора поддержаны', async () => {
        const result = await unsupportedProblemRuleProjects(
            getDb().pool,
            CallFilter.create({ projectIds: ['ok'] }),
        );
        expect(result).toEqual([]);
    });
});
