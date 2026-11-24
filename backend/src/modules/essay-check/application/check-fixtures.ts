import { EssayCheck } from '../domain/essay-check';
import { type EssayCheckResult } from '../domain/essay-check-result';
import { EssayEvaluation } from '../domain/essay-evaluation';
import { EssayRules } from '../domain/essay-rules';
import { EssayText } from '../domain/essay-text';
import { EssayTopic } from '../domain/essay-topic';

export const CHECK_ID = '22222222-2222-4222-8222-222222222222';
export const T0 = new Date('2026-01-10T10:00:00Z');

export function words(n: number): string {
    return Array.from({ length: n }, () => 'слово').join(' ');
}

export function queuedCheck(wordCount = 300, createdAt = T0): EssayCheck {
    return EssayCheck.create({
        id: CHECK_ID,
        topic: EssayTopic.create('Тема'),
        essay: EssayText.create(words(wordCount)),
        source: 'text',
        now: createdAt,
        retentionDays: 30,
    });
}

export function doneResult(): EssayCheckResult {
    return EssayEvaluation.evaluateTooShort(EssayText.create(words(10)), EssayRules.default);
}

export function doneCheck(): EssayCheck {
    const check = queuedCheck();
    check.start(T0);
    check.complete(doneResult(), new Date('2026-01-10T10:01:00Z'));
    return check;
}

export function failedCheck(): EssayCheck {
    const check = queuedCheck();
    check.fail('ESSAY_CHECK_FAILED', new Date('2026-01-10T10:01:00Z'));
    return check;
}
