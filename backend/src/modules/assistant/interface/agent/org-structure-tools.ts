import { tool } from 'langchain';
import { z } from 'zod';
import type { AgentRunContext } from '../../../../shared/agent-capability';
import {
    OrgDepartmentChoiceRequiredError,
    OrgDepartmentNotFoundError,
    OrgEmployeeNotFoundError,
} from '../../domain/org-structure.errors';
import type { OrgStructurePort } from '../../domain/ports/org-structure.port';

const MAX_LIMIT = 50;

const UNAVAILABLE =
    'Сведения об оргструктуре сейчас недоступны. Сообщи об этом пользователю и не придумывай отделы, начальников и сотрудников';

export interface OrgStructureErrorLogger {
    error(fields: { err: unknown; userId: string; tool: string }, message: string): void;
}

const ListEmployeesInput = z.object({
    scope: z.enum(['subordinates', 'department']),
    departmentId: z.string().min(1).optional(),
    query: z.string().optional(),
    limit: z.number().int().min(1).max(MAX_LIMIT).default(MAX_LIMIT),
    page: z.number().int().min(0).default(0),
});

function json(value: unknown): string {
    return JSON.stringify(value);
}

/** Domain failures become text for the model; an unknown failure is logged and reported as unavailability. */
function explain(
    error: unknown,
    tool: string,
    ctx: AgentRunContext,
    logger: OrgStructureErrorLogger | undefined,
): string {
    if (error instanceof OrgDepartmentNotFoundError) return 'Отдел не найден или недоступен';
    if (error instanceof OrgDepartmentChoiceRequiredError) {
        return `Доступно несколько отделов: ${error.departmentNames.join(', ')}. Уточни у пользователя, какой отдел имеется в виду, и повтори с departmentId из get_my_org_structure`;
    }
    if (error instanceof OrgEmployeeNotFoundError) {
        return 'Сотрудник не найден: сведения об оргструктуре недоступны';
    }
    logger?.error({ err: error, userId: ctx.userId, tool }, 'Org structure tool failed');
    return UNAVAILABLE;
}

/**
 * Org structure tools of the router. The user is taken from the run context only,
 * no tool argument can name another one; no email is returned.
 */
// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- tool() generics are inferred per tool
export function createOrgStructureTools(
    port: OrgStructurePort,
    ctx: AgentRunContext,
    logger?: OrgStructureErrorLogger,
) {
    const getMyOrgStructure = tool(
        async () => {
            try {
                return json(await port.position(ctx.userId));
            } catch (error) {
                return json({ error: explain(error, 'get_my_org_structure', ctx, logger) });
            }
        },
        {
            name: 'get_my_org_structure',
            description:
                'Where the current user sits in the organization: his department, manager, whether he is a head, ready variants of "my department" with departmentIds, and the number of subordinates. No input. Call it for every question about the user\'s department, manager or subordinates.',
            schema: z.object({}),
        },
    );

    const listOrgEmployees = tool(
        async (raw: unknown) => {
            const parsed = ListEmployeesInput.safeParse(raw);
            if (!parsed.success) {
                return json({
                    error: `Некорректный запрос: ${parsed.error.issues.map((issue) => `${issue.path.join('.')} ${issue.message}`).join('; ')}`,
                });
            }
            try {
                return json(await port.employees(ctx.userId, parsed.data));
            } catch (error) {
                return json({ error: explain(error, 'list_org_employees', ctx, logger) });
            }
        },
        {
            name: 'list_org_employees',
            description: `Active employees of the user's organization: scope "subordinates" (everyone below the user, he is excluded) or "department" (departmentId from get_my_org_structure; may be omitted when only one variant exists). query filters by full name and login, by words. limit up to ${String(MAX_LIMIT)}, page from 0. Result: employees {id, fullName, login, position, department}, total, hasMore.`,
            schema: z.object({
                scope: z.string().describe('subordinates | department'),
                departmentId: z.string().optional(),
                query: z.string().optional(),
                limit: z
                    .number()
                    .optional()
                    .describe(`Up to ${String(MAX_LIMIT)}, default ${String(MAX_LIMIT)}`),
                page: z.number().optional().describe('From 0, default 0'),
            }),
        },
    );

    return { getMyOrgStructure, listOrgEmployees };
}

export type OrgStructureTools = ReturnType<typeof createOrgStructureTools>;
