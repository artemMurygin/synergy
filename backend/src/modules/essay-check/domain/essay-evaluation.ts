import { CRITERIA, CRITERION_KEYS, type CriterionKey } from './criteria';
import {
    EssayCheckResult,
    type EvaluationItem,
    REQUIREMENT,
    type Verdict,
} from './essay-check-result';
import type { EssayRules } from './essay-rules';
import type { EssayText } from './essay-text';
import type { RawGrading } from './raw-grading';

const PASS: Verdict = 'Зачет';
const FAIL: Verdict = 'Незачет';

export interface EvaluateInput {
    readonly essay: EssayText;
    readonly grading: RawGrading;
    readonly rules: EssayRules;
}

function verdictOf(passed: boolean): Verdict {
    return passed ? PASS : FAIL;
}

function criterion(key: CriterionKey, comment: string, verdict: Verdict): EvaluationItem {
    return { ...CRITERIA[key], comment, verdict };
}

function allCriteria(comment: string): EvaluationItem[] {
    return CRITERION_KEYS.map((key) => criterion(key, comment, FAIL));
}

/** Lowercase and strip all whitespace for lenient fragment matching. */
function squash(value: string): string {
    return value.toLowerCase().replace(/\s+/gu, '');
}

function formatRate(errors: number, wordCount: number): string {
    return ((errors / wordCount) * 100).toFixed(1).replace('.', ',');
}

function volumeComment(wordCount: number, rules: EssayRules): string {
    if (wordCount < rules.minWords) {
        return `Объём ${String(wordCount)} слов — требование не выполнено, минимум ${String(rules.minWords)} слов.`;
    }
    if (wordCount < rules.recommendedWords) {
        return `Объём ${String(wordCount)} слов — требование выполнено, но рекомендуемый объём — от ${String(rules.recommendedWords)} слов.`;
    }
    return `Объём ${String(wordCount)} слов — требование выполнено.`;
}

function grammarCriterion(input: EvaluateInput): EvaluationItem {
    const { essay, grading, rules } = input;
    const haystack = squash(essay.value);
    const counted = grading.k5Errors.filter((e) => haystack.includes(squash(e.fragment)));
    const allowed = Math.floor(essay.wordCount * rules.errorRate);
    const head = `Ошибок: ${String(counted.length)} (${formatRate(counted.length, essay.wordCount)} на 100 слов), допустимо ${String(allowed)}.`;
    const list = counted.map((e) => `«${e.fragment}» → ${e.correction} [${e.type}]`).join('; ');
    return criterion('k5', list ? `${head} ${list}` : head, verdictOf(counted.length <= allowed));
}

export const EssayEvaluation = {
    evaluateTooShort(essay: EssayText, rules: EssayRules): EssayCheckResult {
        const text = `Объём ${String(essay.wordCount)} слов — требование не выполнено, работа не проверяется.`;
        return EssayCheckResult.create({
            verdict: FAIL,
            wordCount: essay.wordCount,
            summary: text,
            requirement: {
                ...REQUIREMENT,
                comment: volumeComment(essay.wordCount, rules),
                verdict: FAIL,
            },
            criteria: allCriteria(text),
            recommendations: [],
        });
    },

    evaluate(input: EvaluateInput): EssayCheckResult {
        const { essay, grading, rules } = input;
        if (essay.wordCount < rules.minWords) return EssayEvaluation.evaluateTooShort(essay, rules);

        const criteria: EvaluationItem[] = [
            criterion('k1', grading.k1.comment, verdictOf(grading.k1.passed)),
            criterion('k2', grading.k2.comment, verdictOf(grading.k2.passed)),
            criterion('k3', grading.k3.comment, verdictOf(grading.k3.passed)),
            criterion('k4', grading.k4.comment, verdictOf(grading.k4.passed)),
            grammarCriterion(input),
        ];
        const isPassed = (i: number): boolean => criteria[i].verdict === PASS;
        const total: Verdict =
            isPassed(0) && isPassed(1) && (isPassed(2) || isPassed(3) || isPassed(4)) ? PASS : FAIL;

        return EssayCheckResult.create({
            verdict: total,
            wordCount: essay.wordCount,
            summary: grading.summary,
            requirement: {
                ...REQUIREMENT,
                comment: volumeComment(essay.wordCount, rules),
                verdict: PASS,
            },
            criteria,
            recommendations: grading.recommendations,
        });
    },
};
