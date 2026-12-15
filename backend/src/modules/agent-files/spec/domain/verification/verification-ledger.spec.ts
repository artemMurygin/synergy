import { describe, expect, it } from 'vitest';
import {
    DocumentVerificationRequiredError,
    VerificationRoundsExhaustedError,
} from '../../../domain/errors';
import { ContentHash } from '../../../domain/verification/content-hash';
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
const h = (s: string): ContentHash => ContentHash.of(Buffer.from(s));
const check = (
    l: VerificationLedger,
    hash: ContentHash,
    report = ok,
    pageTexts: string[] = [],
    fileName = 'f.docx',
): void => {
    l.recordCheck({ fileName, hash, report, pageTexts });
};

describe('VerificationLedger', () => {
    it('непроверенный файл не публикуется: «файл требует проверки»', () => {
        const l = new VerificationLedger(3);
        const call = (): unknown => l.assertPublishable({ fileName: 'f.docx', hash: h('a') });
        expect(call).toThrow(DocumentVerificationRequiredError);
        expect(call).toThrow(/файл требует проверки/i);
        expect(call).not.toThrow(/gfile_verify/);
    });

    it('проверенный хэш публикуется, возвращается последний отчёт', () => {
        const l = new VerificationLedger(3);
        check(l, h('a'), bad);
        expect(l.assertPublishable({ fileName: 'f.docx', hash: h('a') })).toBe(bad);
    });

    it('изменённый файл требует новой проверки', () => {
        const l = new VerificationLedger(3);
        check(l, h('a'));
        expect(() => l.assertPublishable({ fileName: 'f.docx', hash: h('b') })).toThrow(
            /файл изменён и требует проверки/i,
        );
    });

    it('неизменённое вложение публикуется без проверки (null)', () => {
        const l = new VerificationLedger(3);
        l.recordImport({ fileName: 'in.xlsx', hash: h('a') });
        expect(l.assertPublishable({ fileName: 'in.xlsx', hash: h('a') })).toBeNull();
    });

    it('изменённое вложение требует проверки', () => {
        const l = new VerificationLedger(3);
        l.recordImport({ fileName: 'in.xlsx', hash: h('a') });
        expect(() => l.assertPublishable({ fileName: 'in.xlsx', hash: h('b') })).toThrow(
            DocumentVerificationRequiredError,
        );
    });

    it('сверх maxRounds — VerificationRoundsExhaustedError', () => {
        const l = new VerificationLedger(2);
        check(l, h('1'), bad);
        check(l, h('2'), bad);
        expect(() => {
            check(l, h('3'), bad);
        }).toThrow(VerificationRoundsExhaustedError);
    });

    it('после исчерпания публикуется последний проверенный хэш, новый — нет', () => {
        const l = new VerificationLedger(2);
        check(l, h('1'), bad);
        check(l, h('2'), bad);
        expect(l.assertPublishable({ fileName: 'f.docx', hash: h('2') })).toBe(bad);
        expect(() => l.assertPublishable({ fileName: 'f.docx', hash: h('3') })).toThrow(
            DocumentVerificationRequiredError,
        );
    });

    it('после исчерпания правка запрещена, у других файлов разрешена', () => {
        const l = new VerificationLedger(1);
        expect(() => {
            l.assertEditable('f.docx');
        }).not.toThrow();
        check(l, h('1'), bad);
        expect(() => {
            l.assertEditable('f.docx');
        }).toThrow(VerificationRoundsExhaustedError);
        expect(() => {
            l.assertEditable('other.docx');
        }).not.toThrow();
    });

    it('visual_skipped разрешает публикацию', () => {
        const l = new VerificationLedger(3);
        const skipped = VerificationReport.visualSkipped({
            reason: 'нет soffice',
            issues: [],
            totalPages: 2,
        });
        check(l, h('1'), skipped);
        expect(l.assertPublishable({ fileName: 'f.docx', hash: h('1') })?.status).toBe(
            'visual_skipped',
        );
    });

    it('круги считаются по файлам независимо', () => {
        const l = new VerificationLedger(1);
        check(l, h('1'), ok, [], 'a.docx');
        expect(() => {
            check(l, h('1'), ok, [], 'b.docx');
        }).not.toThrow();
    });

    it('rename переносит запись и вложение, forget удаляет', () => {
        const l = new VerificationLedger(1);
        check(l, h('1'), bad, ['p1']);
        l.recordImport({ fileName: 'in.xlsx', hash: h('i') });
        l.rename('f.docx', 'g.docx');
        l.rename('in.xlsx', 'out.xlsx');
        expect(l.assertPublishable({ fileName: 'g.docx', hash: h('1') })).toBe(bad);
        expect(l.assertPublishable({ fileName: 'out.xlsx', hash: h('i') })).toBeNull();
        expect(() => {
            l.assertEditable('g.docx');
        }).toThrow(VerificationRoundsExhaustedError);
        expect(() => l.assertPublishable({ fileName: 'f.docx', hash: h('1') })).toThrow(
            DocumentVerificationRequiredError,
        );
        l.forget('g.docx');
        expect(() => l.assertPublishable({ fileName: 'g.docx', hash: h('1') })).toThrow(
            DocumentVerificationRequiredError,
        );
        expect(l.previousPageTexts('g.docx')).toBeNull();
    });

    it('forget не возвращает потраченные круги', () => {
        const l = new VerificationLedger(1);
        check(l, h('1'), bad);
        l.forget('f.docx');
        expect(() => {
            l.assertEditable('f.docx');
        }).toThrow(VerificationRoundsExhaustedError);
        expect(() => {
            check(l, h('2'));
        }).toThrow(VerificationRoundsExhaustedError);
    });

    it('previousPageTexts отдаёт тексты прошлой проверки', () => {
        const l = new VerificationLedger(3);
        expect(l.previousPageTexts('f.docx')).toBeNull();
        check(l, h('1'), ok, ['a', 'b']);
        expect(l.previousPageTexts('f.docx')).toEqual(['a', 'b']);
        check(l, h('2'), ok, ['a', 'c']);
        expect(l.previousPageTexts('f.docx')).toEqual(['a', 'c']);
    });
});
