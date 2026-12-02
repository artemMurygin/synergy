import { Injectable } from '@nestjs/common';
import { sql, type FragmentSqlToken } from 'slonik';
import { z } from 'zod';
import { TransactionRunnerPort } from '../../../database/postgres/transaction-runner.port';
import { formatFullName } from '../../../shared/people/full-name';
import type { OrgDepartmentNode, OrgEmployeeView } from '../domain/org/org-structure-view';
import { MAX_HIERARCHY_DEPTH } from '../domain/ports/hierarchy-query.port';
import {
    OrgStructureReaderPort,
    type ActiveMembers,
    type ListActiveEmployeesQuery,
} from '../domain/ports/org-structure-reader.port';
import { headedSubtreeCte } from './department-subtree.sql';

const nodeRow = z.object({
    id: z.string(),
    name: z.string(),
    parent_id: z.string().nullable(),
    is_headed: z.boolean(),
});

const employeeRow = z.object({
    id: z.string(),
    login: z.string(),
    last_name: z.string().nullable(),
    first_name: z.string().nullable(),
    middle_name: z.string().nullable(),
    position: z.string().nullable(),
    department_id: z.string().nullable(),
    department_name: z.string().nullable(),
});

const searchText = sql.fragment`translate(lower(concat_ws(' ', p.last_name, p.first_name, p.middle_name, u.login)), 'ё', 'е')`;

function wordPatterns(query: string | undefined): string[] {
    return (query ?? '')
        .toLowerCase()
        .replace(/ё/g, 'е')
        .split(/\s+/)
        .filter((word) => word.length > 0)
        .map((word) => `%${word.replace(/[\\%_]/g, (char) => `\\${char}`)}%`);
}

function toEmployee(raw: unknown): OrgEmployeeView {
    const row = employeeRow.parse(raw);
    return {
        id: row.id,
        fullName: formatFullName(
            { lastName: row.last_name, firstName: row.first_name, middleName: row.middle_name },
            row.login,
        ),
        login: row.login,
        position: row.position,
        department:
            row.department_id === null || row.department_name === null
                ? null
                : { id: row.department_id, name: row.department_name },
    };
}

@Injectable()
export class OrgStructureReader extends OrgStructureReaderPort {
    constructor(private readonly tx: TransactionRunnerPort) {
        super();
    }

    async findHeadedSubtrees(userId: string): Promise<OrgDepartmentNode[]> {
        const rows = await this.tx.executor().any(sql.unsafe`
            WITH RECURSIVE ${headedSubtreeCte(userId, MAX_HIERARCHY_DEPTH)}
            SELECT d.id, d.name, d.parent_id, COALESCE(d.head_user_id = ${userId}::uuid, FALSE) AS is_headed
            FROM auth_departments d
            WHERE d.id IN (SELECT id FROM tree)
            ORDER BY lower(d.name), d.id`);
        return rows.map((raw) => {
            const row = nodeRow.parse(raw);
            return { id: row.id, name: row.name, parentId: row.parent_id, isHeaded: row.is_headed };
        });
    }

    async listActiveEmployees(
        query: ListActiveEmployeesQuery,
    ): Promise<{ employees: OrgEmployeeView[]; total: number }> {
        if (query.departmentIds.length === 0) return { employees: [], total: 0 };
        const conditions: FragmentSqlToken[] = [
            sql.fragment`u.is_active`,
            sql.fragment`p.department_id = ANY (${sql.array(query.departmentIds, 'text')})`,
        ];
        if (query.excludedUserId !== undefined) {
            conditions.push(sql.fragment`u.id <> ${query.excludedUserId}::uuid`);
        }
        for (const pattern of wordPatterns(query.query)) {
            conditions.push(sql.fragment`${searchText} LIKE ${pattern}`);
        }
        const where = sql.fragment`WHERE ${sql.join(conditions, sql.fragment` AND `)}`;
        const from = sql.fragment`
            FROM auth_users u
            JOIN auth_user_profiles p ON p.user_id = u.id
            LEFT JOIN auth_departments d ON d.id = p.department_id`;
        const executor = this.tx.executor();
        const rows = await executor.any(sql.unsafe`
            SELECT u.id::text AS id, u.login, p.last_name, p.first_name, p.middle_name, p.position,
                   d.id AS department_id, d.name AS department_name
            ${from}
            ${where}
            ORDER BY lower(p.last_name), lower(p.first_name), lower(p.middle_name), lower(u.login), u.id
            LIMIT ${query.limit} OFFSET ${query.offset}`);
        const total = await executor.oneFirst(sql.unsafe`
            SELECT count(*)::int ${from} ${where}`);
        return { employees: rows.map(toEmployee), total: z.number().parse(total) };
    }

    async findActiveMemberIds(departmentIds: string[]): Promise<ActiveMembers> {
        if (departmentIds.length === 0) return { memberIds: [], unknownDepartmentIds: [] };
        const ids = sql.array(departmentIds, 'text');
        const executor = this.tx.executor();
        const known = await executor.anyFirst(sql.unsafe`
            SELECT id FROM auth_departments WHERE id = ANY (${ids})`);
        const knownIds = new Set(z.array(z.string()).parse(known));
        const members = await executor.anyFirst(sql.unsafe`
            SELECT u.id::text
            FROM auth_user_profiles p
            JOIN auth_users u ON u.id = p.user_id AND u.is_active
            WHERE p.department_id = ANY (${ids})
            ORDER BY u.id`);
        return {
            memberIds: z.array(z.string()).parse(members),
            unknownDepartmentIds: departmentIds.filter((id) => !knownIds.has(id)),
        };
    }
}
