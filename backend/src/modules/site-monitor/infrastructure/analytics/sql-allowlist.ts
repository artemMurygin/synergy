/** Белые списки проверки аналитического запроса (design.md D3). Всё, чего нет в списках, отклоняется. */

/** Функции, которые можно вызвать без указания схемы. */
export const ALLOWED_FUNCTIONS: ReadonlySet<string> = new Set([
    // агрегаты
    'count',
    'sum',
    'avg',
    'min',
    'max',
    'string_agg',
    'array_agg',
    'bool_and',
    'bool_or',
    'percentile_cont',
    // оконные
    'row_number',
    'rank',
    'dense_rank',
    'lag',
    'lead',
    // даты
    'date_trunc',
    'date_part',
    'extract',
    'age',
    'to_char',
    'make_date',
    'generate_series',
    // строки
    'lower',
    'upper',
    'length',
    'substring',
    'position',
    'split_part',
    'replace',
    'regexp_replace',
    'regexp_match',
    'left',
    'right',
    'trim',
    'concat',
    'concat_ws',
    // прочие
    'coalesce',
    'nullif',
    'greatest',
    'least',
    'round',
    'abs',
    'unnest',
    'array_length',
]);

/**
 * Функции, в которые парсер сам превращает SQL-синтаксис (EXTRACT(... FROM ...), TRIM(...), AT TIME ZONE):
 * они приходят как `pg_catalog.<имя>` с признаком COERCE_SQL_SYNTAX. Явный вызов `pg_catalog.lower(x)` отклоняется.
 */
export const SQL_SYNTAX_FUNCTIONS: ReadonlySet<string> = new Set([
    ...ALLOWED_FUNCTIONS,
    'btrim',
    'ltrim',
    'rtrim',
    'timezone',
]);

/** Значения SQLValueFunction, которые разрешены. */
export const ALLOWED_SQL_VALUE_FUNCTIONS: ReadonlySet<string> = new Set([
    'SVFOP_CURRENT_DATE',
    'SVFOP_CURRENT_TIMESTAMP',
    'SVFOP_LOCALTIMESTAMP',
]);

/** Типы узлов дерева разбора, которые проверка умеет обходить; остальные отклоняются. */
export const ALLOWED_NODE_TYPES: ReadonlySet<string> = new Set([
    'SelectStmt',
    'ResTarget',
    'ColumnRef',
    'A_Const',
    'A_Expr',
    'A_Star',
    'A_Indirection',
    'A_Indices',
    'A_ArrayExpr',
    'BoolExpr',
    'FuncCall',
    'TypeCast',
    'TypeName',
    'RangeVar',
    'RangeSubselect',
    'RangeFunction',
    'JoinExpr',
    'SubLink',
    'CommonTableExpr',
    'WindowDef',
    'SortBy',
    'CaseExpr',
    'CaseWhen',
    'NullTest',
    'BooleanTest',
    'CoalesceExpr',
    'MinMaxExpr',
    'RowExpr',
    'Alias',
    'List',
    'String',
    'Integer',
    'Float',
    'Boolean',
    'SQLValueFunction',
]);

/** Имена представлений монитора: только `sm_*`, без схемы. */
export const ALLOWED_RELATION_PATTERN = /^sm_[a-z0-9_]+$/;
