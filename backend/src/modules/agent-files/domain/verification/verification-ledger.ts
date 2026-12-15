import { DocumentVerificationRequiredError, VerificationRoundsExhaustedError } from '../errors';
import { type ContentHash } from './content-hash';
import { STRUCTURE_ISSUE_KIND } from './document-issue';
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

    constructor(readonly maxRounds: number) {}

    recordCheck(input: {
        fileName: string;
        hash: ContentHash;
        report: VerificationReport;
        pageTexts: readonly string[];
    }): void {
        const rounds = this.roundsOf(input.fileName);
        if (rounds >= this.maxRounds) {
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
            const structural = entry.lastReport.issues.filter(
                (issue) => issue.kind === STRUCTURE_ISSUE_KIND,
            );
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

    assertEditable(fileName: string): void {
        if (this.roundsOf(fileName) >= this.maxRounds) {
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
    }

    /** Удаление файла: проверка и вложение забываются, потраченные круги сохраняются. */
    forget(fileName: string): void {
        const rounds = this.roundsOf(fileName);
        if (rounds > 0) this.retiredRounds.set(fileName, rounds);
        this.entries.delete(fileName);
        this.importedHashes.delete(fileName);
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
