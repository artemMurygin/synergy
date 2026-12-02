import type { LookupItem, MetricCandidate } from './analytics-results';

const normalize = (value: string): string =>
    value.trim().toLowerCase().replaceAll('ё', 'е').replace(/\s+/g, ' ');

const wordsOf = (normalized: string): string[] =>
    normalized.split(/[^\p{L}\p{N}]+/u).filter((w) => w !== '');

const ARCHIVED = /[[(]old[\])]/;

interface Ranked {
    candidate: MetricCandidate;
    tier: number;
    demoted: boolean;
}

function tierOf(
    candidate: MetricCandidate,
    normalizedQuery: string,
    tokens: readonly string[],
): number {
    const title = normalize(candidate.title);
    if (title === normalizedQuery || candidate.metricId === normalizedQuery) return 0;
    const words = new Set(wordsOf(title));
    if (tokens.every((t) => words.has(t))) return 1;
    if (tokens.every((t) => title.includes(t))) return 2;
    // целое слово весит 2, подстрока внутри слова - 1: «ЦИ» целым словом выше «рекомендации»
    const weight = tokens.reduce(
        (sum, t) => sum + (words.has(t) ? 2 : title.includes(t) ? 1 : 0),
        0,
    );
    return 3 + 2 * tokens.length - weight;
}

/**
 * Ранжирует кандидатов справочника метрик: точное совпадение, все слова целыми словами,
 * все слова подстрокой, затем по числу совпавших слов. При равном tier архивные и метрики
 * без оценок ниже, далее больше оценок, title, metricId.
 */
export function rankMetricCandidates(
    query: string,
    candidates: readonly MetricCandidate[],
    limit: number,
): LookupItem[] {
    const normalizedQuery = normalize(query);
    const tokens = wordsOf(normalizedQuery);
    if (tokens.length === 0) return [];
    const ranked: Ranked[] = candidates.map((candidate) => ({
        candidate,
        tier: tierOf(candidate, normalizedQuery, tokens),
        demoted: ARCHIVED.test(normalize(candidate.title)) || candidate.scores === 0,
    }));
    ranked.sort(
        (a, b) =>
            a.tier - b.tier ||
            Number(a.demoted) - Number(b.demoted) ||
            b.candidate.scores - a.candidate.scores ||
            a.candidate.title.localeCompare(b.candidate.title) ||
            a.candidate.metricId.localeCompare(b.candidate.metricId, undefined, { numeric: true }),
    );
    return ranked.slice(0, limit).map(({ candidate }) => ({
        id: candidate.metricId,
        name: candidate.title,
        kind: 'metric' as const,
        extra: {
            projectId: candidate.projectId,
            projectTitle: candidate.projectTitle,
            groupId: candidate.groupId,
            scores: candidate.scores,
            ...(ARCHIVED.test(normalize(candidate.title)) ? { archived: 'yes' } : {}),
        },
    }));
}
