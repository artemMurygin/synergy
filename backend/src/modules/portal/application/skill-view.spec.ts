import { describe, expect, it } from 'vitest';
import type { LinkedRequestView } from '../domain/ports/request-query.port';
import type { SkillView as SkillRow } from '../domain/ports/skill-query.port';
import { toSkillDetailView } from './skill-view';

const row: SkillRow = {
    id: 's1',
    name: 'Навык',
    description: 'Описание',
    status: 'testing',
    agent: { id: 'a1', name: 'Ассистент' },
    products: [{ id: 'p1', slug: 'control-center', name: 'Control Center' }],
    linkedRequestCount: 2,
    createdAt: new Date('2026-11-01T10:00:00.000Z'),
    statusChangedAt: new Date('2026-11-05T10:00:00.000Z'),
    launchedAt: null,
    archivedAt: null,
};

const requests: LinkedRequestView[] = [
    {
        id: 'r2',
        title: 'Новая',
        author: { id: 'u2', login: 'sidorov', fullName: 'Сидоров Сидор' },
        createdAt: new Date('2026-11-04T10:00:00.000Z'),
    },
    {
        id: 'r1',
        title: 'Старая',
        author: { id: 'u1', login: 'ivanov', fullName: 'Иванов Иван' },
        createdAt: new Date('2026-11-02T10:00:00.000Z'),
    },
];

describe('toSkillDetailView', () => {
    it('adds nextStatuses from SkillStatus.allowedNext', () => {
        const view = toSkillDetailView(row, requests);
        expect(view.nextStatuses).toEqual(['launched', 'rework']);
        expect(view.id).toBe('s1');
    });

    it('keeps requests: null', () => {
        expect(toSkillDetailView(row, null).requests).toBeNull();
    });

    it('keeps the requests array as is, without reordering', () => {
        expect(toSkillDetailView(row, requests).requests).toEqual(requests);
    });
});
