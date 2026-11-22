import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    toSkillDetailView,
    toSkillView,
    type SkillAgentGroupView,
} from '../../application/skill-view';
import type { LinkedRequestView } from '../../domain/ports/request-query.port';
import type { SkillView as SkillRow } from '../../domain/ports/skill-query.port';
import {
    type SkillAgentGroupResponse,
    SkillDetailResponse,
    SkillsByAgentResponse,
} from './skills.responses';

// Контракт фронт—бэк для карточки навыка и вида «по агентам»: фикстуры лежат в портале
// (UPDATE_CONTRACT=1 перезаписывает), портал разбирает их Zod-схемами.
const CONTRACT_DIR = resolve(process.cwd(), '../portal/src/test/contract');
const DEVELOPER_FILE = resolve(CONTRACT_DIR, 'skill-detail-developer-response.json');
const EMPLOYEE_FILE = resolve(CONTRACT_DIR, 'skill-detail-employee-response.json');
const BY_AGENT_FILE = resolve(CONTRACT_DIR, 'skills-by-agent-response.json');

const json = (value: unknown): unknown => JSON.parse(JSON.stringify(value));
const update = process.env.UPDATE_CONTRACT === '1';

const CC = { id: 'p1', slug: 'control-center', name: 'Control Center' };
const MH = { id: 'p2', slug: 'manager-helper', name: 'Manager Helper' };

function row(overrides: Partial<SkillRow> & Pick<SkillRow, 'id' | 'name' | 'status'>): SkillRow {
    return {
        description: 'Описание навыка',
        agent: { id: 'g1', name: 'Ассистент' },
        products: [CC, MH],
        linkedRequestCount: 0,
        createdAt: new Date('2026-11-01T10:00:00.000Z'),
        statusChangedAt: new Date('2026-11-05T10:00:00.000Z'),
        launchedAt: null,
        archivedAt: null,
        ...overrides,
    };
}

const requests: LinkedRequestView[] = [
    {
        id: 'r2',
        title: 'Новая заявка',
        author: { id: 'u2', login: 'sidorov', fullName: 'Сидоров Сидор Сидорович' },
        createdAt: new Date('2026-11-04T10:00:00.000Z'),
    },
    {
        id: 'r1',
        title: 'Старая заявка',
        author: { id: 'u1', login: 'ivanov', fullName: 'Иванов Иван Иванович' },
        createdAt: new Date('2026-11-02T10:00:00.000Z'),
    },
];

function check(file: string, actual: unknown): void {
    if (update) writeFileSync(file, `${JSON.stringify(actual, null, 2)}\n`);
    it('portal fixture equals the real backend response', () => {
        expect(existsSync(file)).toBe(true);
        expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(actual);
    });
}

describe('SkillDetailResponse contract fixture, developer', () => {
    const view = toSkillDetailView(
        row({ id: 's1', name: 'Разбор писем', status: 'testing', linkedRequestCount: 2 }),
        requests,
    );
    const actual = json(new SkillDetailResponse(view));
    check(DEVELOPER_FILE, actual);
    it('has two requests of different authors, newest first, and two next statuses', () => {
        const response = actual as SkillDetailResponse;
        expect(response.requests).toHaveLength(2);
        expect(response.nextStatuses).toHaveLength(2);
    });
});

describe('SkillDetailResponse contract fixture, employee', () => {
    const view = toSkillDetailView(
        row({ id: 's1', name: 'Разбор писем', status: 'testing', linkedRequestCount: 2 }),
        null,
    );
    const actual = json(new SkillDetailResponse(view));
    check(EMPLOYEE_FILE, actual);
    it('has requests: null and requestsCount 2', () => {
        const response = actual as SkillDetailResponse;
        expect(response.requests).toBeNull();
        expect(response.requestsCount).toBe(2);
    });
});

describe('SkillsByAgentResponse contract fixture', () => {
    const groups: SkillAgentGroupView[] = [
        {
            agent: { id: 'g1', name: 'Ассистент' },
            products: [CC, MH],
            skills: [
                row({ id: 's1', name: 'Черновик ответа', status: 'planned' }),
                row({ id: 's2', name: 'Разбор писем', status: 'testing', linkedRequestCount: 2 }),
                row({
                    id: 's3',
                    name: 'Сводка встречи',
                    status: 'launched',
                    launchedAt: new Date('2026-11-03T10:00:00.000Z'),
                }),
            ].map(toSkillView),
        },
        {
            agent: { id: 'g2', name: 'Аудитор' },
            products: [CC],
            skills: [
                row({
                    id: 's4',
                    name: 'Проверка договора',
                    status: 'planned',
                    agent: { id: 'g2', name: 'Аудитор' },
                    products: [CC],
                }),
            ].map(toSkillView),
        },
    ];
    const actual = json(new SkillsByAgentResponse({ groups, total: 4 }));
    check(BY_AGENT_FILE, actual);
    it('groups carry agent, products and skills', () => {
        const response = actual as SkillsByAgentResponse;
        expect(response.total).toBe(4);
        expect(
            response.groups.map((g: SkillAgentGroupResponse) => g.skills.map((s) => s.status)),
        ).toEqual([['planned', 'testing', 'launched'], ['planned']]);
    });
});
