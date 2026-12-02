import type { Dimension, Measure } from './dimensions';
import type { CallSection } from './call-sections-spec.value-object';

/** Строка агрегации: значения измерений (читаемые имена + id) и посчитанные показатели. */
export interface AggregateRow {
    /** Измерение -> значение (id/ключ/дата). */
    dimensions: Partial<Record<Dimension, string | null>>;
    /** Измерение -> читаемое имя значения. */
    labels: Partial<Record<Dimension, string | null>>;
    calls: number;
    /** Показатель -> значение; null, если не вычисляется для строки. */
    measures: Partial<Record<Measure, number | null>>;
    /** Звонки без сопоставленного отдела (только при группировке по отделу). */
    unmatchedCalls?: number;
}

export type SnippetSource = 'summary' | 'metric_reason';

export interface CallSnippet {
    source: SnippetSource;
    text: string;
}

export interface CallSearchItem {
    id: string;
    callCreatedAt: string | null;
    employee: string | null;
    projectId: string | null;
    /** `COALESCE(проект, звонок)`; null, если пространство не известно. */
    spaceId: string | null;
    projectTitle: string | null;
    scorePercent: number | null;
    durationSeconds: number | null;
    /** Проблемный звонок по правилу проекта; null, если правило не вычисляется. */
    problem: boolean | null;
    tags?: { tagId: string; tagName: string; valueId: string; value: string }[];
    metrics?: { metricId: string; name: string; score: number | null; maxScore: number | null }[];
    groups?: { groupId: string; name: string; scorePercent: number | null }[];
    summaries?: { typeId: string; type: string; text: string }[];
    /** Фрагменты `ts_headline` (<= 3 на звонок, <= 160 символов) с источником. */
    snippets?: CallSnippet[];
    /** Есть совпадение в расшифровке; только при поиске по расшифровке, без текста реплик. */
    transcriptMatch?: boolean;
}

export interface CallSections {
    callId: string;
    projectId: string;
    /** Пространство проекта (приоритет) или звонка; null, если не известно. */
    spaceId: string | null;
    sections: Partial<Record<CallSection, unknown>>;
}

export type LookupKind =
    | 'employee'
    | 'department'
    | 'project'
    | 'metric'
    | 'metric_group'
    | 'tag'
    | 'summary_type'
    | 'field';

export interface LookupItem {
    id: string;
    name: string;
    kind: LookupKind;
    /** Доп. сведения: родительский тег/проект, число звонков и т.п. */
    extra?: Record<string, string | number | null>;
}

/** Кандидат-метрика для ранжирования справочника: число оценок и проект приходят из хранилища. */
export interface MetricCandidate {
    metricId: string;
    title: string;
    projectId: string;
    projectTitle: string | null;
    groupId: string | null;
    scores: number;
}

export interface EmployeeCandidate {
    key: string;
    fullName: string;
    managerId: string | null;
    projects: string[];
    calls: number;
}
