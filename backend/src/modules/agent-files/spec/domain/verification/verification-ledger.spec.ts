import { describe, expect, it } from 'vitest';
import {
    DocumentVerificationRequiredError,
    VerificationRoundsExhaustedError,
} from '../../../domain/errors';
import { ContentHash } from '../../../domain/verification/content-hash';
import { DocumentIssue, OoxmlStructureIssue } from '../../../domain/verification/document-issue';
import { PdfProvenance } from '../../../domain/verification/pdf-provenance';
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
const broken = VerificationReport.withIssues({
    issues: [OoxmlStructureIssue.of('связь на отсутствующую часть')],
    reviewedPages: [],
    totalPages: 0,
});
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
    describe('повреждённый файл при исчерпанных кругах', () => {
        it('не публикуется, но правится и проверяется снова, после исправления публикуется', () => {
            const l = new VerificationLedger(1);
            check(l, h('1'), broken);
            expect(() => l.assertPublishable({ fileName: 'f.docx', hash: h('1') })).toThrow(
                DocumentVerificationRequiredError,
            );
            expect(() => {
                l.assertEditable('f.docx');
            }).not.toThrow();
            check(l, h('2'), broken);
            check(l, h('3'));
            expect(l.assertPublishable({ fileName: 'f.docx', hash: h('3') })).toBe(ok);
        });

        it('после исправления лимит снова действует: править и проверять нельзя', () => {
            const l = new VerificationLedger(1);
            check(l, h('1'), broken);
            check(l, h('2'));
            expect(() => {
                l.assertEditable('f.docx');
            }).toThrow(VerificationRoundsExhaustedError);
            expect(() => {
                check(l, h('3'));
            }).toThrow(VerificationRoundsExhaustedError);
        });

        it('удалённый повреждённый файл можно создать и проверить под тем же именем', () => {
            const l = new VerificationLedger(1);
            check(l, h('1'), broken);
            l.forget('f.docx');
            expect(() => {
                l.assertEditable('f.docx');
            }).not.toThrow();
            check(l, h('2'));
            expect(l.assertPublishable({ fileName: 'f.docx', hash: h('2') })).toBe(ok);
        });

        it('rename переносит признак повреждения на новое имя', () => {
            const l = new VerificationLedger(1);
            check(l, h('1'), broken);
            l.rename('f.docx', 'g.docx');
            expect(() => {
                l.assertEditable('g.docx');
            }).not.toThrow();
            check(l, h('2'), ok, [], 'g.docx');
            expect(l.assertPublishable({ fileName: 'g.docx', hash: h('2') })).toBe(ok);
        });
    });

    describe('происхождение PDF', () => {
        const provenance = (source = 'a', pdf = 'pdf'): PdfProvenance =>
            PdfProvenance.of({
                pdfName: 'f.pdf',
                pdfHash: h(pdf),
                sourceName: 'f.docx',
                sourceHash: h(source),
            });

        it('PDF без записи об экспорте не публикуется', () => {
            const l = new VerificationLedger(3);
            check(l, h('a'));
            expect(l.isPublishablePdf(h('pdf'), h('a'))).toBe(false);
        });

        it('публикуется, если экспорт записан, исходник не изменён и проверен', () => {
            const l = new VerificationLedger(3);
            check(l, h('a'));
            l.recordPdfExport(provenance());
            expect(l.isPublishablePdf(h('pdf'), h('a'))).toBe(true);
        });

        it('изменённый исходник или его отсутствие закрывают публикацию', () => {
            const l = new VerificationLedger(3);
            check(l, h('a'));
            l.recordPdfExport(provenance());
            expect(l.isPublishablePdf(h('pdf'), h('b'))).toBe(false);
            expect(l.isPublishablePdf(h('pdf'), null)).toBe(false);
        });

        it('исходник без проверки этого хэша не даёт публиковать PDF', () => {
            const l = new VerificationLedger(3);
            check(l, h('other'));
            l.recordPdfExport(provenance());
            expect(l.isPublishablePdf(h('pdf'), h('a'))).toBe(false);
        });

        it('исходник с повреждением не даёт публиковать PDF', () => {
            const l = new VerificationLedger(3);
            check(l, h('a'), broken);
            l.recordPdfExport(provenance());
            expect(l.isPublishablePdf(h('pdf'), h('a'))).toBe(false);
        });

        it('неизменённое вложение считается проверенным исходником', () => {
            const l = new VerificationLedger(3);
            l.recordImport({ fileName: 'f.docx', hash: h('a') });
            l.recordPdfExport(provenance());
            expect(l.isPublishablePdf(h('pdf'), h('a'))).toBe(true);
        });
    });
});
