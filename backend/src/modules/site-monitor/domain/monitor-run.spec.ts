import { describe, expect, it } from 'vitest';
import { BlockKey } from './block-key';
import { CardKey } from './card-key';
import { InvalidRunTransitionError, RunNotUploadingError, ShotNotExpectedError } from './errors';
import { MonitorRun, type RunHeader } from './monitor-run';
import { ReportDate } from './report-date';

const CARD_A = 'a'.repeat(64);
const CARD_B = 'b'.repeat(64);
const NOW = new Date('2026-11-26T08:00:00Z');

const header: RunHeader = {
    pagesChecked: 13346,
    added: 26,
    removed: 0,
    changedPages: 446,
    cards: 309,
    sharedFiltered: { appeared: 1, disappeared: 2, pagesTotal: 3 },
    ignoredByRules: 4,
};

function newRun(): MonitorRun {
    return MonitorRun.createUploading({
        id: 'run-1',
        date: ReportDate.parse('2026-11-26'),
        oldDate: ReportDate.parse('2026-11-24'),
        header,
        reliabilitySummary: { notDownloaded: 1, doubtful: 6 },
        now: NOW,
        shots: [
            {
                cardKey: CardKey.parse(CARD_A),
                blockKey: BlockKey.parse('changed:0'),
                side: 'old',
                unavailable: null,
            },
            {
                cardKey: CardKey.parse(CARD_A),
                blockKey: BlockKey.parse('changed:0'),
                side: 'new',
                unavailable: null,
            },
            {
                cardKey: CardKey.parse(CARD_B),
                blockKey: BlockKey.parse('added:0'),
                side: 'new',
                unavailable: null,
            },
            {
                cardKey: CardKey.parse(CARD_B),
                blockKey: BlockKey.parse('removed:1'),
                side: 'old',
                unavailable: 'no_old_html',
            },
        ],
    });
}

const a = CardKey.parse(CARD_A);
const b = CardKey.parse(CARD_B);

describe('MonitorRun', () => {
    it('is created in uploading with expected shots only for those without a reason', () => {
        const run = newRun();
        expect(run.status).toBe('uploading');
        expect(run.publishedAt).toBeNull();
        expect(run.shots).toHaveLength(4);
        expect(run.shots.filter((s) => s.expected)).toHaveLength(3);
        const unavailable = run.shots.find((s) => s.unavailable === 'no_old_html');
        expect(unavailable?.expected).toBe(false);
    });

    it('rejects side old for added and new for removed blocks', () => {
        expect(() =>
            MonitorRun.createUploading({
                id: 'r',
                date: ReportDate.parse('2026-11-26'),
                oldDate: null,
                header,
                reliabilitySummary: { notDownloaded: 0, doubtful: 0 },
                now: NOW,
                shots: [
                    {
                        cardKey: a,
                        blockKey: BlockKey.parse('added:0'),
                        side: 'old',
                        unavailable: null,
                    },
                ],
            }),
        ).toThrow();
        expect(() =>
            MonitorRun.createUploading({
                id: 'r',
                date: ReportDate.parse('2026-11-26'),
                oldDate: null,
                header,
                reliabilitySummary: { notDownloaded: 0, doubtful: 0 },
                now: NOW,
                shots: [
                    {
                        cardKey: a,
                        blockKey: BlockKey.parse('removed:0'),
                        side: 'new',
                        unavailable: null,
                    },
                ],
            }),
        ).toThrow();
    });

    it('accepts an expected shot while uploading', () => {
        const run = newRun();
        run.acceptShot(a, BlockKey.parse('changed:0'), 'old', 'site-monitor/run-1/x.png', 1234);
        const shot = run.shots.find((s) => s.side === 'old' && s.cardKey.equals(a));
        expect(shot?.objectKey).toBe('site-monitor/run-1/x.png');
        expect(shot?.sizeBytes).toBe(1234);
    });

    it('allows replacing an already uploaded shot', () => {
        const run = newRun();
        run.acceptShot(a, BlockKey.parse('changed:0'), 'old', 'k1', 1);
        run.acceptShot(a, BlockKey.parse('changed:0'), 'old', 'k1', 2);
        expect(run.shots.find((s) => s.side === 'old' && s.cardKey.equals(a))?.sizeBytes).toBe(2);
    });

    it('rejects a shot that is not expected', () => {
        const run = newRun();
        expect(() => {
            run.acceptShot(a, BlockKey.parse('changed:9'), 'old', 'k', 1);
        }).toThrow(ShotNotExpectedError);
        expect(() => {
            run.acceptShot(b, BlockKey.parse('removed:1'), 'old', 'k', 1);
        }).toThrow(ShotNotExpectedError);
        expect(() => {
            run.acceptShot(b, BlockKey.parse('added:0'), 'old', 'k', 1);
        }).toThrow(ShotNotExpectedError);
    });

    it('does not touch shots of a run that rejects the shot', () => {
        const run = newRun();
        expect(() => {
            run.acceptShot(a, BlockKey.parse('changed:9'), 'old', 'k', 1);
        }).toThrow(ShotNotExpectedError);
        expect(run.shots.every((s) => s.objectKey === null)).toBe(true);
    });

    it('rejects a shot when not uploading', () => {
        const run = newRun();
        run.publish(NOW);
        expect(() => {
            run.acceptShot(a, BlockKey.parse('changed:0'), 'old', 'k', 1);
        }).toThrow(RunNotUploadingError);
    });

    it('publishes and marks missing expected shots as not_uploaded', () => {
        const run = newRun();
        run.acceptShot(a, BlockKey.parse('changed:0'), 'old', 'k', 1);
        const result = run.publish(NOW);
        expect(result).toEqual({ missingShots: 2 });
        expect(run.status).toBe('published');
        expect(run.publishedAt).toEqual(NOW);
        const missing = run.shots.filter((s) => s.unavailable === 'not_uploaded');
        expect(missing).toHaveLength(2);
        expect(missing.every((s) => s.objectKey === null)).toBe(true);
        expect(run.shots.find((s) => s.unavailable === 'no_old_html')).toBeDefined();
    });

    it('publish of a published run changes nothing and returns the same result', () => {
        const run = newRun();
        run.publish(NOW);
        const later = new Date('2026-11-26T09:00:00Z');
        expect(run.publish(later)).toEqual({ missingShots: 3 });
        expect(run.publishedAt).toEqual(NOW);
    });

    it('supersedes only a published run', () => {
        const run = newRun();
        expect(() => {
            run.supersede();
        }).toThrow(InvalidRunTransitionError);
        run.publish(NOW);
        run.supersede();
        expect(run.status).toBe('superseded');
        expect(() => run.publish(NOW)).toThrow(RunNotUploadingError);
        expect(() => {
            run.supersede();
        }).toThrow(InvalidRunTransitionError);
    });
});

describe('MonitorRun.purgeShots', () => {
    it('expires uploaded shots, keeps other reasons and stamps shotsPurgedAt', () => {
        const run = newRun();
        run.acceptShot(a, BlockKey.parse('changed:0'), 'old', 'k/old.png', 10);
        run.publish(NOW);
        const purgedAt = new Date('2027-02-25T00:00:00Z');

        run.purgeShots(purgedAt);

        expect(run.shotsPurgedAt).toEqual(purgedAt);
        const byReason = run.shots.map((shot) => [shot.unavailable, shot.objectKey]);
        expect(byReason).toEqual([
            ['expired', null],
            ['not_uploaded', null],
            ['not_uploaded', null],
            ['no_old_html', null],
        ]);
    });
});
