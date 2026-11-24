import { describe, expect, it } from 'vitest';

import type { EssayCheckResult } from './essay-check-result';
import { EssayEvaluation } from './essay-evaluation';
import { EssayRules } from './essay-rules';
import { EssayText } from './essay-text';
import type { RawGrading } from './raw-grading';

const rules = EssayRules.default;

function essayOf(words: number, prefix = ''): EssayText {
    return EssayText.restore(`${prefix} ${'слово '.repeat(words)}`.trim());
}

function grading(overrides: Partial<RawGrading> = {}): RawGrading {
    return {
        independence: { passed: true, comment: 'Текст самостоятельный.' },
        k1: { passed: true, comment: 'Тема раскрыта.' },
        k2: { passed: true, comment: 'Аргументы есть.' },
        k3: { passed: true, comment: 'Логика ясна.' },
        k4: { passed: true, comment: 'Речь хорошая.' },
        k5Errors: [],
        summary: 'Хорошая работа.',
        recommendations: ['Расширить аргументацию.'],
        ...overrides,
    };
}

const ok = { passed: true, comment: 'Самостоятельно.' };

function run(essay: EssayText, g: RawGrading, independence = ok): EssayCheckResult {
    return EssayEvaluation.evaluate({ essay, grading: g, independence, rules });
}

function errors(n: number, fragment = 'ашибка'): RawGrading['k5Errors'] {
    return Array.from({ length: n }, () => ({
        fragment,
        correction: 'ошибка',
        type: 'орфография' as const,
    }));
}

describe('EssayEvaluation.evaluateTooShort', () => {
    it('230 слов: все незачёт, требование №2 не проверялось', () => {
        const r = EssayEvaluation.evaluateTooShort(essayOf(230), rules);
        const text = 'Объём 230 слов — требование №1 не выполнено, работа не проверяется.';
        expect(r.verdict).toBe('Незачет');
        expect(r.wordCount).toBe(230);
        expect(r.requirements[0].verdict).toBe('Незачет');
        expect(r.requirements[0].comment).toMatch(/^Объём 230 слов — /);
        expect(r.requirements[1].verdict).toBe('Не проверялось');
        expect(r.criteria.map((c) => c.name)).toEqual(['К1', 'К2', 'К3', 'К4', 'К5']);
        for (const c of r.criteria) {
            expect(c.verdict).toBe('Незачет');
            expect(c.comment).toBe(text);
        }
        expect(r.summary).toBe(text);
        expect(r.recommendations).toEqual([]);
    });
});

describe('EssayEvaluation.evaluate: требования и К5', () => {
    it('250 слов: объём зачёт, комментарий про рекомендуемые 350', () => {
        const r = run(essayOf(250), grading());
        expect(r.requirements[0].verdict).toBe('Зачет');
        expect(r.requirements[0].comment).toContain('350');
    });

    it('349 слов упоминает 350, 350 слов — нет', () => {
        expect(run(essayOf(349), grading()).requirements[0].comment).toContain('350');
        expect(run(essayOf(350), grading()).requirements[0].comment).not.toContain('рекомендуемый');
    });

    it('требование №2 берётся из IndependenceVerdict', () => {
        const r = run(essayOf(300), grading(), { passed: true, comment: 'Свой текст.' });
        expect(r.requirements[1].verdict).toBe('Зачет');
        expect(r.requirements[1].comment).toBe('Свой текст.');
    });

    it('К5: 17 ошибок на 350 словах — зачёт, 18 — незачёт', () => {
        const essay = essayOf(348, 'Тут ашибка');
        expect(essay.wordCount).toBe(350);
        const pass = run(essay, grading({ k5Errors: errors(17) }));
        expect(pass.criteria[4].verdict).toBe('Зачет');
        expect(pass.criteria[4].comment).toContain('допустимо 17');
        const fail = run(essay, grading({ k5Errors: errors(18) }));
        expect(fail.criteria[4].verdict).toBe('Незачет');
    });

    it('К5: ошибки с фрагментом вне текста отбрасываются', () => {
        const essay = essayOf(348, 'Тут ашибка');
        const r = run(essay, grading({ k5Errors: [...errors(17), ...errors(5, 'нет такого')] }));
        expect(r.criteria[4].verdict).toBe('Зачет');
        expect(r.criteria[4].comment).toContain('Ошибок: 17 ');
    });

    it('К5: сопоставление без учёта регистра и пробелов', () => {
        const essay = essayOf(347, 'Тут Ашибка  вот');
        const r = run(essay, grading({ k5Errors: errors(1, 'ашибка вот') }));
        expect(r.criteria[4].comment).toContain('Ошибок: 1 ');
    });

    it('К5: формат комментария для 358 слов и 2 ошибок', () => {
        const essay = essayOf(356, 'Тут ашибка');
        expect(essay.wordCount).toBe(358);
        const r = run(
            essay,
            grading({
                k5Errors: [
                    { fragment: 'ашибка', correction: 'ошибка', type: 'орфография' },
                    { fragment: 'слово', correction: 'слова', type: 'грамматика' },
                ],
            }),
        );
        expect(r.criteria[4].comment).toBe(
            'Ошибок: 2 (0,6 на 100 слов), допустимо 17. «ашибка» → ошибка [орфография]; «слово» → слова [грамматика]',
        );
    });
});

describe('EssayEvaluation.evaluate: итог и обнуление', () => {
    const essay = essayOf(400);
    const bad = { passed: false, comment: 'Не так.' };

    it('К1 незачёт → итог незачёт', () => {
        const r = run(essay, grading({ k1: bad }));
        expect(r.criteria[0].verdict).toBe('Незачет');
        expect(r.verdict).toBe('Незачет');
    });

    it('К1, К2 зачёт; из К3–К5 зачёт только К5 → зачёт', () => {
        const r = run(essay, grading({ k3: bad, k4: bad }));
        expect(r.criteria.map((c) => c.verdict)).toEqual([
            'Зачет',
            'Зачет',
            'Незачет',
            'Незачет',
            'Зачет',
        ]);
        expect(r.verdict).toBe('Зачет');
    });

    it('К3–К5 все незачёт → итог незачёт', () => {
        const r = run(essay, grading({ k3: bad, k4: bad, k5Errors: errors(21, 'слово') }));
        expect(r.criteria[4].verdict).toBe('Незачет');
        expect(r.verdict).toBe('Незачет');
    });

    it('все зачёт: summary и рекомендации из RawGrading', () => {
        const r = run(essay, grading());
        expect(r.verdict).toBe('Зачет');
        expect(r.summary).toBe('Хорошая работа.');
        expect(r.recommendations).toEqual(['Расширить аргументацию.']);
    });

    it('требование №2 незачёт → все критерии незачёт и итог незачёт', () => {
        const r = run(essay, grading(), { passed: false, comment: 'Скопировано.' });
        expect(r.requirements[1].verdict).toBe('Незачет');
        expect(r.verdict).toBe('Незачет');
        for (const c of r.criteria) {
            expect(c.verdict).toBe('Незачет');
            expect(c.comment).toContain('Требование №2');
        }
        expect(r.summary).toBe('Хорошая работа.');
    });
});
