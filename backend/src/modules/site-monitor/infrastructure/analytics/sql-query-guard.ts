import { Injectable } from '@nestjs/common';
import { parse } from 'libpg-query';

import type { AnalyticsSql } from '../../application/analytics/analytics-sql';
import { SiteMonitorSqlGuardPort } from '../../application/ports/site-monitor-sql-guard.port';
import { AnalyticsQueryError } from '../../domain/errors';
import {
    ALLOWED_FUNCTIONS,
    ALLOWED_NODE_TYPES,
    ALLOWED_RELATION_PATTERN,
    ALLOWED_SQL_VALUE_FUNCTIONS,
    SQL_SYNTAX_FUNCTIONS,
} from './sql-allowlist';

type Json = Record<string, unknown>;

const READ_ONLY_MESSAGE = 'разрешён только запрос на чтение';

function reject(message: string): never {
    throw new AnalyticsQueryError('rejected', message);
}

function isObject(value: unknown): value is Json {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Имена из списка узлов `String` (funcname, fields и т.п.). */
function stringNames(list: unknown): string[] {
    if (!Array.isArray(list)) return [];
    return list.map((item) => {
        const sval = isObject(item) && isObject(item.String) ? item.String.sval : undefined;
        return typeof sval === 'string' ? sval : '?';
    });
}

/**
 * Проверка аналитического запроса настоящим парсером PostgreSQL (design.md D3): ровно один SELECT,
 * только `sm_*` и CTE запроса, функции из белого списка, неизвестный узел дерева - отказ.
 */
@Injectable()
export class SqlQueryGuard extends SiteMonitorSqlGuardPort {
    async check(sql: AnalyticsSql): Promise<void> {
        let result: { stmts?: { stmt?: unknown }[] };
        try {
            result = await parse(sql.text);
        } catch (error) {
            const message = error instanceof Error ? error.message : 'не удалось разобрать запрос';
            throw new AnalyticsQueryError(
                'rejected',
                `синтаксическая ошибка в запросе: ${message}`,
            );
        }
        const stmts = result.stmts ?? [];
        if (stmts.length !== 1) reject(`${READ_ONLY_MESSAGE}: нужен ровно один оператор`);
        const stmt = stmts[0]?.stmt;
        if (!isObject(stmt) || !isObject(stmt.SelectStmt)) reject(READ_ONLY_MESSAGE);
        this.walkSelect(stmt.SelectStmt, new Set());
    }

    /** SelectStmt (обёрнутый или нет): WITH, INTO, FOR UPDATE, области видимости CTE. */
    private walkSelect(select: Json, scope: ReadonlySet<string>): void {
        if (select.intoClause !== undefined) reject(`${READ_ONLY_MESSAGE}: SELECT INTO запрещён`);
        if (select.lockingClause !== undefined)
            reject(`${READ_ONLY_MESSAGE}: блокирующие предложения запрещены`);

        let inner = scope;
        const withClause = select.withClause;
        if (isObject(withClause)) {
            const names = new Set(scope);
            const recursive = withClause.recursive === true;
            const ctes = Array.isArray(withClause.ctes) ? (withClause.ctes as unknown[]) : [];
            for (const entry of ctes) {
                const cte = isObject(entry) ? entry.CommonTableExpr : undefined;
                if (!isObject(cte) || typeof cte.ctename !== 'string') reject(READ_ONLY_MESSAGE);
                if (recursive) names.add(cte.ctename);
                this.walkValue(cte.ctequery, new Set(names));
                names.add(cte.ctename);
            }
            inner = names;
        }

        for (const [key, value] of Object.entries(select)) {
            if (key === 'withClause') continue;
            if ((key === 'larg' || key === 'rarg') && isObject(value)) {
                this.walkSelect(value, inner);
            } else {
                this.walkValue(value, inner);
            }
        }
    }

    private walkValue(value: unknown, scope: ReadonlySet<string>): void {
        if (Array.isArray(value)) {
            for (const item of value) this.walkValue(item, scope);
            return;
        }
        if (!isObject(value)) return;

        const keys = Object.keys(value);
        const only = keys.length === 1 ? keys[0] : undefined;
        if (only !== undefined && /^[A-Z]/.test(only) && isObject(value[only])) {
            this.walkNode(only, value[only], scope);
            return;
        }
        for (const child of Object.values(value)) this.walkValue(child, scope);
    }

    private walkNode(type: string, node: Json, scope: ReadonlySet<string>): void {
        if (!ALLOWED_NODE_TYPES.has(type))
            reject(`${READ_ONLY_MESSAGE}: неподдерживаемая конструкция ${type}`);
        switch (type) {
            case 'SelectStmt':
                this.walkSelect(node, scope);
                return;
            case 'RangeVar':
                this.checkRelation(node, scope);
                return;
            case 'FuncCall':
                this.checkFunction(node);
                break;
            case 'SQLValueFunction': {
                const op = typeof node.op === 'string' ? node.op : '';
                if (!ALLOWED_SQL_VALUE_FUNCTIONS.has(op))
                    reject(`недоступная функция: ${op.replace('SVFOP_', '').toLowerCase()}`);
                return;
            }
            default:
                break;
        }
        for (const child of Object.values(node)) this.walkValue(child, scope);
    }

    private checkRelation(node: Json, scope: ReadonlySet<string>): void {
        const relname = typeof node.relname === 'string' ? node.relname : '?';
        const qualified = [node.catalogname, node.schemaname, relname]
            .filter((p) => typeof p === 'string')
            .join('.');
        if (typeof node.schemaname === 'string' || typeof node.catalogname === 'string') {
            reject(`недоступный объект: ${qualified}`);
        }
        if (scope.has(relname) || ALLOWED_RELATION_PATTERN.test(relname)) return;
        reject(`недоступный объект: ${relname}`);
    }

    private checkFunction(node: Json): void {
        const names = stringNames(node.funcname);
        const name = names[names.length - 1] ?? '?';
        if (names.length === 1 && ALLOWED_FUNCTIONS.has(name)) return;
        if (
            names.length === 2 &&
            names[0] === 'pg_catalog' &&
            node.funcformat === 'COERCE_SQL_SYNTAX' &&
            SQL_SYNTAX_FUNCTIONS.has(name)
        ) {
            return;
        }
        reject(`недоступная функция: ${names.join('.')}`);
    }
}
