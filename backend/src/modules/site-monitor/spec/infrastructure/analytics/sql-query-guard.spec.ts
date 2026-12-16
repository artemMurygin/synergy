import { describe, expect, it } from 'vitest';

import { AnalyticsSql } from '../../../application/analytics/analytics-sql';
import { AnalyticsQueryError } from '../../../domain/errors';
import { SqlQueryGuard } from '../../../infrastructure/analytics/sql-query-guard';

const guard = new SqlQueryGuard();

async function rejection(sql: string): Promise<AnalyticsQueryError> {
    try {
        await guard.check(AnalyticsSql.of(sql));
    } catch (error) {
        expect(error).toBeInstanceOf(AnalyticsQueryError);
        expect((error as AnalyticsQueryError).reason).toBe('rejected');
        return error as AnalyticsQueryError;
    }
    throw new Error(`запрос не отклонён: ${sql}`);
}

describe('SqlQueryGuard: разрешённые запросы', () => {
    const allowed: [string, string][] = [
        ['SELECT по sm_*', 'SELECT date, title FROM sm_cards ORDER BY date DESC LIMIT 10'],
        ['WITH, имя CTE как таблица', 'WITH x AS (SELECT date FROM sm_days) SELECT * FROM x'],
        [
            'несколько CTE, второй видит первый',
            'WITH a AS (SELECT date FROM sm_days), b AS (SELECT date FROM a) SELECT * FROM b',
        ],
        [
            'JOIN',
            'SELECT c.title, p.path FROM sm_cards c JOIN sm_card_pages p ON p.date = c.date AND p.card_key = c.card_key',
        ],
        [
            'подзапрос в WHERE',
            'SELECT * FROM sm_cards WHERE date IN (SELECT date FROM sm_days WHERE pages_added > 0)',
        ],
        ['подзапрос в FROM', 'SELECT t.n FROM (SELECT count(*) AS n FROM sm_cards) t'],
        [
            'оконные функции',
            'SELECT date, row_number() OVER (PARTITION BY card_key ORDER BY date), lag(title) OVER (ORDER BY date) FROM sm_cards',
        ],
        [
            'count(DISTINCT)',
            'SELECT card_key, count(DISTINCT date) FROM sm_card_pages GROUP BY card_key',
        ],
        ['date_trunc', "SELECT date_trunc('month', date) AS m, count(*) FROM sm_cards GROUP BY 1"],
        [
            'generate_series в FROM',
            "SELECT d::date FROM generate_series(CURRENT_DATE - 30, CURRENT_DATE, interval '1 day') d",
        ],
        ['ILIKE', "SELECT * FROM sm_cards WHERE title ILIKE '%цен%'"],
        ['приведение ::date', "SELECT * FROM sm_days WHERE date >= '2026-01-01'::date"],
        ['CURRENT_DATE', 'SELECT * FROM sm_days WHERE date = CURRENT_DATE'],
        ['UNION', 'SELECT date FROM sm_pages_added UNION ALL SELECT date FROM sm_pages_removed'],
        [
            'extract/trim/substring',
            "SELECT extract(year FROM date), trim(title), substring(title from 1 for 3), position('a' in title) FROM sm_cards",
        ],
        [
            'рекурсивный CTE',
            'WITH RECURSIVE r AS (SELECT 1 AS n UNION ALL SELECT n + 1 FROM r WHERE n < 5) SELECT * FROM r',
        ],
        ['точка с запятой в конце', 'SELECT 1 FROM sm_days;'],
        [
            'coalesce, CASE, BETWEEN',
            "SELECT coalesce(tag, 'x'), CASE WHEN pages_count > 1 THEN 1 ELSE 0 END FROM sm_cards WHERE date BETWEEN '2026-01-01' AND '2026-02-01'",
        ],
    ];
    it.each(allowed)('%s', async (_name, sql) => {
        await expect(guard.check(AnalyticsSql.of(sql))).resolves.toBeUndefined();
    });
});

describe('SqlQueryGuard: отклонённые запросы', () => {
    const readOnly = 'разрешён только запрос на чтение';
    const rejected: [string, string, string][] = [
        ['INSERT', "INSERT INTO sm_days(date) VALUES ('2026-01-01')", readOnly],
        ['UPDATE', "UPDATE sm_cards SET title = 'x'", readOnly],
        ['DELETE', 'DELETE FROM sm_cards WHERE true', readOnly],
        ['DROP', 'DROP TABLE sm_cards', readOnly],
        ['COPY', "COPY sm_cards TO '/tmp/x'", readOnly],
        ['SET', "SET statement_timeout = '0'", readOnly],
        ['два оператора', 'SELECT 1 FROM sm_days; SELECT 2 FROM sm_days', readOnly],
        ['SELECT INTO', 'SELECT * INTO tmp FROM sm_cards', readOnly],
        ['FOR UPDATE', 'SELECT * FROM sm_cards FOR UPDATE', readOnly],
        ['DML в CTE', 'WITH d AS (DELETE FROM sm_cards RETURNING *) SELECT * FROM d', readOnly],
        ['auth_users', 'SELECT * FROM auth_users', 'недоступный объект: auth_users'],
        [
            'site_monitor_cards',
            'SELECT * FROM site_monitor_cards',
            'недоступный объект: site_monitor_cards',
        ],
        ['схема public', 'SELECT * FROM public.sm_cards', 'недоступный объект: public.sm_cards'],
        [
            'pg_catalog.pg_user',
            'SELECT * FROM pg_catalog.pg_user',
            'недоступный объект: pg_catalog.pg_user',
        ],
        ['pg_user без схемы', 'SELECT * FROM pg_user', 'недоступный объект: pg_user'],
        ['pg_settings', 'SELECT * FROM pg_settings', 'недоступный объект: pg_settings'],
        [
            'information_schema',
            'SELECT * FROM information_schema.tables',
            'недоступный объект: information_schema.tables',
        ],
        [
            'таблица чужая в подзапросе WHERE',
            'SELECT * FROM sm_days WHERE date IN (SELECT created_at FROM auth_users)',
            'недоступный объект: auth_users',
        ],
        [
            'CTE затеняет чужую таблицу внутри себя',
            'WITH auth_users AS (SELECT * FROM auth_users) SELECT * FROM auth_users',
            'недоступный объект: auth_users',
        ],
        [
            'CTE не видна вне своего подзапроса',
            'SELECT * FROM (WITH t AS (SELECT 1) SELECT * FROM t) a, t',
            'недоступный объект: t',
        ],
        [
            'CTE не видна в предыдущей CTE',
            'WITH a AS (SELECT * FROM b), b AS (SELECT 1) SELECT * FROM a',
            'недоступный объект: b',
        ],
        [
            'set_config',
            "SELECT set_config('statement_timeout', '0', false)",
            'недоступная функция: set_config',
        ],
        [
            'current_setting',
            "SELECT current_setting('server_version')",
            'недоступная функция: current_setting',
        ],
        ['pg_sleep', 'SELECT pg_sleep(10)', 'недоступная функция: pg_sleep'],
        ['pg_sleep в FROM', 'SELECT * FROM pg_sleep(10)', 'недоступная функция: pg_sleep'],
        ['pg_read_file', "SELECT pg_read_file('/etc/passwd')", 'недоступная функция: pg_read_file'],
        ['lo_import', "SELECT lo_import('/etc/passwd')", 'недоступная функция: lo_import'],
        [
            'dblink',
            "SELECT * FROM dblink('host=x', 'select 1') AS t(a int)",
            'недоступная функция: dblink',
        ],
        [
            'функция в WHERE',
            'SELECT * FROM sm_days WHERE pg_sleep(1) IS NULL',
            'недоступная функция: pg_sleep',
        ],
        [
            'pg_catalog.lower явным вызовом',
            'SELECT pg_catalog.lower(title) FROM sm_cards',
            'недоступная функция: pg_catalog.lower',
        ],
        [
            'функция в схеме public',
            'SELECT public.lower(title) FROM sm_cards',
            'недоступная функция: public.lower',
        ],
        ['CURRENT_USER', 'SELECT CURRENT_USER', 'недоступная функция: current_user'],
        ['SESSION_USER', 'SELECT session_user', 'недоступная функция: session_user'],
        ['параметр ParamRef', 'SELECT * FROM sm_days WHERE date = $1', readOnly],
    ];
    it.each(rejected)('%s', async (_name, sql, text) => {
        const error = await rejection(sql);
        expect(error.message).toContain(text);
    });

    it('синтаксическая ошибка даёт понятный текст', async () => {
        const error = await rejection('SELEC * FROM sm_cards');
        expect(error.message).toMatch(/^синтаксическая ошибка в запросе: /);
        expect(error.message).toContain('syntax error');
    });

    it('неизвестный тип узла отклоняется', async () => {
        const unknown = new SqlQueryGuard();
        // GROUPING SETS не входит в белый список узлов
        const error = await unknown
            .check(
                AnalyticsSql.of(
                    'SELECT date, count(*) FROM sm_cards GROUP BY GROUPING SETS ((date), ())',
                ),
            )
            .catch((e: unknown) => e);
        expect(error).toBeInstanceOf(AnalyticsQueryError);
        expect((error as AnalyticsQueryError).message).toContain('неподдерживаемая конструкция');
    });
});
