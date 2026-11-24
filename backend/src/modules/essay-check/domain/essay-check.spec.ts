import { describe, expect, it } from 'vitest';
import { CRITERIA, CRITERION_KEYS } from './criteria';
import { EssayCheckInvalidTransitionError } from './errors';
import { EssayCheck } from './essay-check';
import { EssayCheckResult } from './essay-check-result';
import { EssayText } from './essay-text';
import { EssayTopic } from './essay-topic';

const t0 = new Date('2026-01-01T10:00:00Z');
const t1 = new Date('2026-01-01T10:01:00Z');
const t2 = new Date('2026-01-01T10:02:00Z');

const makeCheck = (): EssayCheck =>
    EssayCheck.create({
        id: '11111111-1111-4111-8111-111111111111',
        topic: EssayTopic.create('Тема'),
        essay: EssayText.create('Один два три'),
        source: 'text',
        now: t0,
        retentionDays: 30,
    });

const result = (): EssayCheckResult =>
    EssayCheckResult.create({
        verdict: 'Зачет',
        wordCount: 3,
        summary: 'ok',
        requirements: [
            { name: 'Требование №1', description: 'Объём', comment: 'c', verdict: 'Зачет' },
            {
                name: 'Требование №2',
                description: 'Самостоятельность',
                comment: 'c',
                verdict: 'Зачет',
            },
        ],
        criteria: CRITERION_KEYS.map((k) => ({
            ...CRITERIA[k],
            comment: 'c',
            verdict: 'Зачет' as const,
        })),
        recommendations: ['r'],
    });

describe('EssayCheck', () => {
    it('create: queued, expiresAt = createdAt + retentionDays, без result и errorCode', () => {
        const check = makeCheck();
        expect(check.status).toBe('queued');
        expect(check.createdAt).toEqual(t0);
        expect(check.expiresAt).toEqual(new Date('2026-01-31T10:00:00Z'));
        expect(check.result).toBeNull();
        expect(check.errorCode).toBeNull();
        expect(check.startedAt).toBeNull();
        expect(check.completedAt).toBeNull();
        expect(check.source).toBe('text');
    });

    it('queued -> processing -> done: result есть, errorCode нет', () => {
        const check = makeCheck();
        check.start(t1);
        expect(check.status).toBe('processing');
        expect(check.startedAt).toEqual(t1);
        check.complete(result(), t2);
        expect(check.status).toBe('done');
        expect(check.result).not.toBeNull();
        expect(check.errorCode).toBeNull();
        expect(check.completedAt).toEqual(t2);
    });

    it('processing -> failed: errorCode есть, result нет', () => {
        const check = makeCheck();
        check.start(t1);
        check.fail('ESSAY_CHECK_FAILED', t2);
        expect(check.status).toBe('failed');
        expect(check.errorCode).toBe('ESSAY_CHECK_FAILED');
        expect(check.result).toBeNull();
        expect(check.completedAt).toEqual(t2);
    });

    it('queued -> failed разрешён', () => {
        const check = makeCheck();
        check.fail('X', t1);
        expect(check.status).toBe('failed');
    });

    it('недопустимые переходы бросают EssayCheckInvalidTransitionError', () => {
        const queued = makeCheck();
        expect(() => {
            queued.complete(result(), t1);
        }).toThrow(EssayCheckInvalidTransitionError);

        const processing = makeCheck();
        processing.start(t1);
        expect(() => {
            processing.start(t2);
        }).toThrow(EssayCheckInvalidTransitionError);

        const done = makeCheck();
        done.start(t1);
        done.complete(result(), t2);
        expect(() => {
            done.start(t2);
        }).toThrow(EssayCheckInvalidTransitionError);
        expect(() => {
            done.fail('X', t2);
        }).toThrow(EssayCheckInvalidTransitionError);
        expect(() => {
            done.complete(result(), t2);
        }).toThrow(EssayCheckInvalidTransitionError);

        const failed = makeCheck();
        failed.fail('X', t1);
        expect(() => {
            failed.start(t2);
        }).toThrow(EssayCheckInvalidTransitionError);
        expect(() => {
            failed.complete(result(), t2);
        }).toThrow(EssayCheckInvalidTransitionError);
        expect(() => {
            failed.fail('Y', t2);
        }).toThrow(EssayCheckInvalidTransitionError);
    });

    it('isStale: queued/processing старше порога', () => {
        const check = makeCheck();
        expect(check.isStale(new Date('2026-01-01T10:09:59Z'), 10)).toBe(false);
        expect(check.isStale(new Date('2026-01-01T10:10:01Z'), 10)).toBe(true);
        check.start(t1);
        expect(check.isStale(new Date(t1.getTime() + 10 * 60_000 + 1000), 10)).toBe(true);
    });

    it('isStale: processing считается от начала обработки', () => {
        const check = makeCheck();
        check.start(new Date('2026-01-01T10:08:00Z'));
        expect(check.isStale(new Date('2026-01-01T10:12:00Z'), 10)).toBe(false);
        expect(check.isStale(new Date('2026-01-01T10:18:01Z'), 10)).toBe(true);
    });

    it('isStale: done и failed никогда не зависшие', () => {
        const done = makeCheck();
        done.start(t1);
        done.complete(result(), t2);
        expect(done.isStale(new Date('2027-01-01T00:00:00Z'), 10)).toBe(false);
        const failed = makeCheck();
        failed.fail('X', t1);
        expect(failed.isStale(new Date('2027-01-01T00:00:00Z'), 10)).toBe(false);
    });
});
