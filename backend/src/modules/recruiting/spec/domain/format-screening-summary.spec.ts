import { describe, expect, it } from 'vitest';
import { formatScreeningSummary } from '../../domain/format-screening-summary';
import { ResumeEvaluation } from '../../domain/resume-evaluation';
import { ResumeVerdict } from '../../domain/resume-verdict';
import { Screening } from '../../domain/screening';
import { ScreeningCriteria } from '../../domain/screening-criteria';
import { type FailedCode } from '../../domain/screening-outcome';
import { ScreeningPlan } from '../../domain/screening-plan';
import { SearchParams } from '../../domain/search-params';
import { SheetTarget } from '../../domain/sheet-target';

const NOW = new Date('2026-12-09T10:00:00Z');

function screening(): Screening {
    const s = Screening.create({
        id: 's1',
        number: 42,
        ownerId: 'u1',
        sessionId: 'c1',
        plan: ScreeningPlan.create({
            title: 'Менеджеры ВЭД',
            search: SearchParams.create({ text: 'ВЭД' }),
            criteria: ScreeningCriteria.create({ mustHave: ['ВЭД'] }),
            target: 30,
            sheet: SheetTarget.create({
                spreadsheetId: 'sheet123',
                sheetId: 7,
                sheetTitle: 'Лист1',
                linkColumn: 'A',
                summaryColumn: 'B',
                createHeaders: false,
            }),
        }),
        now: NOW,
    });
    s.start(NOW);
    s.recordPage({ viewed: 100, evaluated: 100, matched: 8, written: 8, pageWasEmpty: false });
    return s;
}

function evaluation(id: string, score: number, summary: string, written = true): ResumeEvaluation {
    const e = ResumeEvaluation.create({
        screeningId: 's1',
        resumeId: id,
        resumeUrl: `https://hh.ru/resume/${id}`,
        verdict: ResumeVerdict.create({ decision: 'match', score, summary, unverifiable: [] }),
        evaluatedAt: NOW,
    });
    if (written) e.markWritten(NOW);
    return e;
}

describe('formatScreeningSummary', () => {
    it('contains number, title, status, reason, counters and sheet link', () => {
        const s = screening();
        s.finish({ kind: 'completed', reason: 'target_reached' }, NOW);
        const text = formatScreeningSummary(s, []);
        expect(text).toContain('№42');
        expect(text).toContain('Менеджеры ВЭД');
        expect(text).toContain('завершена');
        expect(text).toContain('цель достигнута');
        expect(text).toContain('Просмотрено: 100');
        expect(text).toContain('подошло: 8');
        expect(text).toContain('записано: 8');
        expect(text).toContain('https://docs.google.com/spreadsheets/d/sheet123/edit#gid=7');
    });

    it('lists at most 5 written resumes with the highest score, with first sentence', () => {
        const s = screening();
        s.finish({ kind: 'completed', reason: 'exhausted' }, NOW);
        const top = [
            evaluation('a', 3, 'Первая. Вторая.'),
            evaluation('b', 9, 'Отличный опыт ВЭД. Знает английский.'),
            evaluation('c', 7, 'C'),
            evaluation('d', 6, 'D'),
            evaluation('e', 8, 'E'),
            evaluation('f', 4, 'F'),
            evaluation('g', 10, 'Не записан.', false),
        ];
        const text = formatScreeningSummary(s, top);
        expect(text).toContain('https://hh.ru/resume/b');
        expect(text).toContain('балл 9');
        expect(text).toContain('Отличный опыт ВЭД.');
        expect(text).not.toContain('Знает английский');
        expect(text).not.toContain('resume/a');
        expect(text).not.toContain('resume/g');
        expect(text.indexOf('resume/b')).toBeLessThan(text.indexOf('resume/e'));
    });

    it.each([
        ['hh_auth_lost', 'токен hh'],
        ['sheet_access_lost', 'доступ к таблице'],
        ['hh_daily_limit', 'завтра'],
        ['internal', 'позже'],
    ] as [FailedCode, string][])('failed %s has a hint', (code, hint) => {
        const s = screening();
        s.fail(code, NOW);
        const text = formatScreeningSummary(s, []);
        expect(text).toContain('Что делать');
        expect(text).toContain(hint);
    });

    it('hh_daily_limit says the limit is exhausted and written is kept', () => {
        const s = screening();
        s.fail('hh_daily_limit', NOW);
        const text = formatScreeningSummary(s, []);
        expect(text).toContain('лимит поиска hh на сегодня исчерпан');
        expect(text).toContain('записанное сохранено');
    });

    it('cancelled has no hint and says cancelled', () => {
        const s = screening();
        s.finish({ kind: 'cancelled' }, NOW);
        const text = formatScreeningSummary(s, []);
        expect(text).toContain('отменена');
        expect(text).not.toContain('Что делать');
    });
});
