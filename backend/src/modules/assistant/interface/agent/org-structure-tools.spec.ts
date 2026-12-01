import { describe, expect, it, vi } from 'vitest';
import { AgentRunContext } from '../../../../shared/agent-capability';
import {
    OrgDepartmentChoiceRequiredError,
    OrgDepartmentNotFoundError,
    OrgEmployeeNotFoundError,
} from '../../domain/org-structure.errors';
import {
    OrgStructurePort,
    type OrgEmployeesPage,
    type OrgEmployeesQuery,
    type OrgPosition,
} from '../../domain/ports/org-structure.port';
import { createOrgStructureTools } from './org-structure-tools';

const POSITION: OrgPosition = {
    department: { id: 'd1', name: 'Продажи' },
    manager: { id: 'boss', fullName: 'Петров Пётр' },
    isHead: true,
    myDepartments: [
        {
            departmentId: 'd1',
            name: 'Продажи',
            departmentIds: ['d1', 'd2'],
            departmentNames: ['Продажи', 'Розница'],
        },
    ],
    subordinateCount: 3,
};

const PAGE: OrgEmployeesPage = {
    employees: [
        {
            id: 'e1',
            fullName: 'Иванов Иван',
            login: 'ivanov',
            position: 'Менеджер',
            department: { id: 'd1', name: 'Продажи' },
        },
    ],
    total: 1,
    hasMore: false,
};

class FakePort extends OrgStructurePort {
    position = vi.fn<(userId: string) => Promise<OrgPosition>>(() => Promise.resolve(POSITION));
    employees = vi.fn<(userId: string, query: OrgEmployeesQuery) => Promise<OrgEmployeesPage>>(() =>
        Promise.resolve(PAGE),
    );
}

const ctx = AgentRunContext.create({ userId: 'me', threadId: 't-1' });

async function call(
    tool: { invoke(input: never): Promise<unknown> },
    input: Record<string, unknown> = {},
): Promise<Record<string, unknown>> {
    const raw = await tool.invoke(input as never);
    return JSON.parse(raw as string) as Record<string, unknown>;
}

describe('createOrgStructureTools', () => {
    it('names the tools get_my_org_structure and list_org_employees', () => {
        const tools = createOrgStructureTools(new FakePort(), ctx);

        expect(tools.getMyOrgStructure.name).toBe('get_my_org_structure');
        expect(tools.listOrgEmployees.name).toBe('list_org_employees');
    });

    it('takes the user from the run context only', async () => {
        const port = new FakePort();
        const tools = createOrgStructureTools(port, ctx);

        await call(tools.getMyOrgStructure, { userId: 'other' });
        await call(tools.listOrgEmployees, { scope: 'subordinates', userId: 'other' });

        expect(port.position).toHaveBeenCalledWith('me');
        expect(port.employees).toHaveBeenCalledWith(
            'me',
            expect.objectContaining({ scope: 'subordinates' }),
        );
    });

    it('returns the position without email', async () => {
        const tools = createOrgStructureTools(new FakePort(), ctx);

        const result = await call(tools.getMyOrgStructure);

        expect(result).toEqual(POSITION);
        expect(JSON.stringify(result)).not.toMatch(/email|@/i);
    });

    it('lists employees with defaults for limit and page', async () => {
        const port = new FakePort();
        const tools = createOrgStructureTools(port, ctx);

        const result = await call(tools.listOrgEmployees, {
            scope: 'department',
            departmentId: 'd1',
            query: 'иван',
        });

        expect(result).toEqual(PAGE);
        expect(port.employees).toHaveBeenCalledWith('me', {
            scope: 'department',
            departmentId: 'd1',
            query: 'иван',
            limit: 50,
            page: 0,
        });
    });

    it('rejects limit above 50 and an unknown scope as text', async () => {
        const port = new FakePort();
        const tools = createOrgStructureTools(port, ctx);

        const tooMany = await call(tools.listOrgEmployees, { scope: 'subordinates', limit: 51 });
        const badScope = await call(tools.listOrgEmployees, { scope: 'all' });

        expect(typeof tooMany.error).toBe('string');
        expect(typeof badScope.error).toBe('string');
        expect(port.employees).not.toHaveBeenCalled();
    });

    it('answers an unavailable department like a missing one', async () => {
        const port = new FakePort();
        port.employees.mockRejectedValue(new OrgDepartmentNotFoundError());
        const tools = createOrgStructureTools(port, ctx);

        const result = await call(tools.listOrgEmployees, {
            scope: 'department',
            departmentId: 'x',
        });

        expect(result.error).toMatch(/отдел не найден или недоступен/i);
    });

    it('asks to choose when several departments are available', async () => {
        const port = new FakePort();
        port.employees.mockRejectedValue(
            new OrgDepartmentChoiceRequiredError(['Продажи', 'Сервис']),
        );
        const tools = createOrgStructureTools(port, ctx);

        const result = await call(tools.listOrgEmployees, { scope: 'department' });

        expect(result.error).toContain('Продажи');
        expect(result.error).toContain('Сервис');
        expect(result.error).toMatch(/уточни/i);
    });

    it('answers explicitly when the user is not found', async () => {
        const port = new FakePort();
        port.position.mockRejectedValue(new OrgEmployeeNotFoundError());
        const tools = createOrgStructureTools(port, ctx);

        const result = await call(tools.getMyOrgStructure);

        expect(typeof result.error).toBe('string');
    });

    it('turns an unknown failure into an unavailability answer and logs it', async () => {
        const port = new FakePort();
        port.position.mockRejectedValue(new Error('db down'));
        port.employees.mockRejectedValue(new Error('db down'));
        const logger = { error: vi.fn() };
        const tools = createOrgStructureTools(port, ctx, logger);

        const position = errorOf(await tools.getMyOrgStructure.invoke({} as never));
        const employees = errorOf(
            await tools.listOrgEmployees.invoke({ scope: 'subordinates' } as never),
        );

        for (const error of [position, employees]) {
            expect(error).toMatch(/недоступн/i);
            expect(error).not.toContain('db down');
        }
        expect(logger.error).toHaveBeenCalledTimes(2);
        expect(logger.error).toHaveBeenCalledWith(
            expect.objectContaining({ userId: ctx.userId, err: new Error('db down') }),
            expect.any(String),
        );
    });

    it('answers about unavailability without a logger too', async () => {
        const port = new FakePort();
        port.position.mockRejectedValue(new Error('db down'));
        const tools = createOrgStructureTools(port, ctx);
        expect(errorOf(await tools.getMyOrgStructure.invoke({} as never))).toMatch(/недоступн/i);
    });
});

function errorOf(raw: unknown): string {
    const parsed: unknown = JSON.parse(String(raw));
    if (typeof parsed === 'object' && parsed !== null && 'error' in parsed) {
        return String(parsed.error);
    }
    return '';
}
