import { describe, expect, it } from 'vitest';
import {
    DocumentVerificationRequiredError,
    VerificationRoundsExhaustedError,
} from '../../../domain/errors';
import { DocumentIssue } from '../../../domain/verification/document-issue';
import { VerificationLedger } from '../../../domain/verification/verification-ledger';
import { VerificationReport } from '../../../domain/verification/verification-report';

const issue = DocumentIssue.of({
    source: 'visual',
    kind: 'clipping',
    page: 1,
    location: null,
    description: 'обрезка',
});
const ok = VerificationReport.accepted({ reviewedPages: [1], totalPages: 1 });
const bad = VerificationReport.withIssues({ issues: [issue], reviewedPages: [1], totalPages: 1 });

describe('VerificationLedger', () => {
    it('непроверенный файл не выдаётся', () => {
        const l = new VerificationLedger(3);
        expect(() => l.assertDeliverable({ fileId: 'f', currentVersion: 1 })).toThrow(
            DocumentVerificationRequiredError,
        );
    });

    it('проверенная версия выдаётся', () => {
        const l = new VerificationLedger(3);
        l.recordCheck({ fileId: 'f', version: 4, report: ok });
        const e = l.assertDeliverable({ fileId: 'f', currentVersion: 4 });
        expect(e.rounds).toBe(1);
        expect(e.verifiedVersion).toBe(4);
        expect(e.lastReport).toBe(ok);
    });

    it('изменённая версия требует новой проверки', () => {
        const l = new VerificationLedger(3);
        l.recordCheck({ fileId: 'f', version: 4, report: ok });
        expect(() => l.assertDeliverable({ fileId: 'f', currentVersion: 5 })).toThrow(
            /изменён и требует проверки/,
        );
    });

    it('сверх maxRounds — VerificationRoundsExhaustedError', () => {
        const l = new VerificationLedger(2);
        l.recordCheck({ fileId: 'f', version: 1, report: bad });
        l.recordCheck({ fileId: 'f', version: 2, report: bad });
        expect(() => {
            l.recordCheck({ fileId: 'f', version: 3, report: bad });
        }).toThrow(VerificationRoundsExhaustedError);
    });

    it('при исчерпанном лимите с замечаниями выдача разрешена, запись содержит замечания', () => {
        const l = new VerificationLedger(1);
        l.recordCheck({ fileId: 'f', version: 1, report: bad });
        const e = l.assertDeliverable({ fileId: 'f', currentVersion: 1 });
        expect(e.lastReport.issues).toEqual([issue]);
    });

    it('правка после последнего круга не выдаётся без проверки', () => {
        const l = new VerificationLedger(2);
        l.recordCheck({ fileId: 'f', version: 1, report: bad });
        l.recordCheck({ fileId: 'f', version: 2, report: bad });
        expect(() => l.assertDeliverable({ fileId: 'f', currentVersion: 3 })).toThrow(
            DocumentVerificationRequiredError,
        );
    });

    it('после исчерпания кругов правки файла запрещены, выдача проверенной версии разрешена', () => {
        const l = new VerificationLedger(1);
        expect(() => {
            l.assertEditable('f');
        }).not.toThrow();
        l.recordCheck({ fileId: 'f', version: 1, report: bad });
        expect(() => {
            l.assertEditable('f');
        }).toThrow(VerificationRoundsExhaustedError);
        expect(() => {
            l.assertEditable('other');
        }).not.toThrow();
        expect(l.assertDeliverable({ fileId: 'f', currentVersion: 1 }).lastReport).toBe(bad);
    });

    it('собственное изменение после проверенной версии (выдача прав) не требует новой проверки', () => {
        const l = new VerificationLedger(3);
        l.recordCheck({ fileId: 'f', version: 4, report: ok });
        l.acknowledgeOwnChange({ fileId: 'f', fromVersion: 4, toVersion: 5 });
        expect(l.assertDeliverable({ fileId: 'f', currentVersion: 5 }).lastReport).toBe(ok);
    });

    it('собственное изменение не легализует чужую непроверенную правку', () => {
        const l = new VerificationLedger(3);
        l.recordCheck({ fileId: 'f', version: 4, report: ok });
        l.acknowledgeOwnChange({ fileId: 'f', fromVersion: 6, toVersion: 7 });
        expect(() => l.assertDeliverable({ fileId: 'f', currentVersion: 7 })).toThrow(
            DocumentVerificationRequiredError,
        );
    });

    it('visual_skipped разрешает выдачу', () => {
        const l = new VerificationLedger(3);
        const skipped = VerificationReport.visualSkipped({
            reason: 'нет модели',
            issues: [],
            totalPages: 2,
        });
        l.recordCheck({ fileId: 'f', version: 1, report: skipped });
        expect(l.assertDeliverable({ fileId: 'f', currentVersion: 1 }).lastReport.status).toBe(
            'visual_skipped',
        );
    });

    it('круги считаются по файлам независимо', () => {
        const l = new VerificationLedger(1);
        l.recordCheck({ fileId: 'a', version: 1, report: ok });
        expect(() => {
            l.recordCheck({ fileId: 'b', version: 1, report: ok });
        }).not.toThrow();
    });
});
