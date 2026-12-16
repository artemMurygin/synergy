import { DocumentVerificationRequiredError, VerificationRoundsExhaustedError } from '../errors';
import { type ContentHash } from './content-hash';
import { type DocumentIssue, STRUCTURE_ISSUE_KIND } from './document-issue';
import { type PdfProvenance } from './pdf-provenance';
import { type VerificationReport } from './verification-report';

export interface VerificationEntry {
    readonly fileName: string;
    readonly verifiedHash: ContentHash;
    readonly rounds: number;
    readonly lastReport: VerificationReport;
    /** Текст страниц при последней проверке: основа выбора изменённых страниц. */
    readonly pageTexts: readonly string[];
}

/** Журнал проверок запуска по имени файла рабочей папки: шлюз публикации офисных файлов. */
export class VerificationLedger {
    private readonly entries = new Map<string, VerificationEntry>();
    private readonly importedHashes = new Map<string, ContentHash>();
    /** Круги удалённых файлов: удаление и пересоздание под тем же именем не обнуляет лимит. */
    private readonly retiredRounds = new Map<string, number>();
    /** Файлы, последняя проверка которых нашла повреждение: их можно исправлять сверх лимита кругов. */
    private readonly brokenFiles = new Set<string>();
    /** PDF, полученные экспортом: хэш PDF -> происхождение. */
    private readonly pdfExports = new Map<string, PdfProvenance>();

    constructor(readonly maxRounds: number) {}

    recordCheck(input: {
        fileName: string;
        hash: ContentHash;
        report: VerificationReport;
        pageTexts: readonly string[];
    }): void {
        const rounds = this.roundsOf(input.fileName);
        if (this.isRoundsLimitReached(input.fileName)) {
            throw new VerificationRoundsExhaustedError(
                `Лимит кругов проверки (${String(this.maxRounds)}) исчерпан: файл можно публиковать с оставшимися замечаниями`,
            );
        }
        this.entries.set(input.fileName, {
            fileName: input.fileName,
            verifiedHash: input.hash,
            rounds: rounds + 1,
            lastReport: input.report,
            pageTexts: input.pageTexts,
        });
        if (structuralIssues(input.report).length > 0) this.brokenFiles.add(input.fileName);
        else this.brokenFiles.delete(input.fileName);
    }

    /** Запоминает хэш неизменённого вложения: оно публикуется без проверки. */
    recordImport(input: { fileName: string; hash: ContentHash }): void {
        this.importedHashes.set(input.fileName, input.hash);
    }

    /** Последний отчёт для проверенного файла; `null` для неизменённого вложения. */
    assertPublishable(input: { fileName: string; hash: ContentHash }): VerificationReport | null {
        const entry = this.entries.get(input.fileName);
        if (entry?.verifiedHash.equals(input.hash) === true) {
            // Повреждённый файл не публикуется даже при исчерпанных кругах: его нужно исправить.
            const structural = structuralIssues(entry.lastReport);
            if (structural.length > 0) {
                throw new DocumentVerificationRequiredError(
                    `Публикация отклонена, пока файл не исправлен: ${structural.map((issue) => issue.toText()).join('; ')}`,
                );
            }
            return entry.lastReport;
        }
        const imported = this.importedHashes.get(input.fileName);
        if (imported?.equals(input.hash) === true) return null;
        if (entry === undefined && imported === undefined) {
            throw new DocumentVerificationRequiredError(
                'Файл требует проверки: сначала вызовите file_verify',
            );
        }
        throw new DocumentVerificationRequiredError(
            'Файл изменён и требует проверки: вызовите file_verify',
        );
    }

    /** Запоминает PDF, полученный экспортом проверенного файла. */
    recordPdfExport(provenance: PdfProvenance): void {
        this.pdfExports.set(provenance.pdfHash.value, provenance);
    }

    /** Имя исходника, из которого получен PDF с этим хэшем; `null`, если PDF не экспортирован. */
    pdfSourceName(pdfHash: ContentHash): string | null {
        return this.pdfExports.get(pdfHash.value)?.sourceName ?? null;
    }

    /**
     * PDF публикуется, только если он получен экспортом, исходник с тем же хэшем не изменился
     * и эта версия исходника проверена (без повреждений) или является неизменённым вложением.
     */
    isPublishablePdf(pdfHash: ContentHash, currentSourceHash: ContentHash | null): boolean {
        const provenance = this.pdfExports.get(pdfHash.value);
        if (provenance === undefined || currentSourceHash === null) return false;
        if (!provenance.sourceHash.equals(currentSourceHash)) return false;
        return this.isVerifiedHash(currentSourceHash);
    }

    private isVerifiedHash(hash: ContentHash): boolean {
        for (const entry of this.entries.values()) {
            if (
                entry.verifiedHash.equals(hash) &&
                structuralIssues(entry.lastReport).length === 0
            ) {
                return true;
            }
        }
        for (const imported of this.importedHashes.values()) {
            if (imported.equals(hash)) return true;
        }
        return false;
    }

    assertEditable(fileName: string): void {
        if (this.isRoundsLimitReached(fileName)) {
            throw new VerificationRoundsExhaustedError(
                `Лимит кругов проверки (${String(this.maxRounds)}) исчерпан: править файл в этом запуске нельзя, опубликуйте его с оставшимися замечаниями`,
            );
        }
    }

    rename(from: string, to: string): void {
        const entry = this.entries.get(from);
        if (entry !== undefined) {
            this.entries.delete(from);
            this.entries.set(to, { ...entry, fileName: to });
        }
        const imported = this.importedHashes.get(from);
        if (imported !== undefined) {
            this.importedHashes.delete(from);
            this.importedHashes.set(to, imported);
        }
        if (this.brokenFiles.delete(from)) this.brokenFiles.add(to);
    }

    /** Удаление файла: проверка и вложение забываются, потраченные круги и признак повреждения сохраняются. */
    forget(fileName: string): void {
        const rounds = this.roundsOf(fileName);
        if (rounds > 0) this.retiredRounds.set(fileName, rounds);
        this.entries.delete(fileName);
        this.importedHashes.delete(fileName);
    }

    private isRoundsLimitReached(fileName: string): boolean {
        return this.roundsOf(fileName) >= this.maxRounds && !this.brokenFiles.has(fileName);
    }

    private roundsOf(fileName: string): number {
        return Math.max(
            this.entries.get(fileName)?.rounds ?? 0,
            this.retiredRounds.get(fileName) ?? 0,
        );
    }

    previousPageTexts(fileName: string): readonly string[] | null {
        return this.entries.get(fileName)?.pageTexts ?? null;
    }
}

function structuralIssues(report: VerificationReport): readonly DocumentIssue[] {
    return report.issues.filter((issue) => issue.kind === STRUCTURE_ISSUE_KIND);
}
