import { DocumentVerificationRequiredError, VerificationRoundsExhaustedError } from '../errors';
import { type VerificationReport } from './verification-report';

export interface VerificationEntry {
    readonly fileId: string;
    readonly verifiedVersion: number | null;
    readonly rounds: number;
    readonly lastReport: VerificationReport;
}

/** Журнал проверок на запуск: шлюз выдачи Google-файлов. */
export class VerificationLedger {
    private readonly entries = new Map<string, VerificationEntry>();

    constructor(readonly maxRounds: number) {}

    recordCheck(input: { fileId: string; version: number; report: VerificationReport }): void {
        const rounds = this.entries.get(input.fileId)?.rounds ?? 0;
        if (rounds >= this.maxRounds) {
            throw new VerificationRoundsExhaustedError(
                `Лимит кругов проверки (${String(this.maxRounds)}) исчерпан: файл можно выдавать с оставшимися замечаниями`,
            );
        }
        this.entries.set(input.fileId, {
            fileId: input.fileId,
            verifiedVersion: input.version,
            rounds: rounds + 1,
            lastReport: input.report,
        });
    }

    assertDeliverable(input: { fileId: string; currentVersion: number }): VerificationEntry {
        const entry = this.entries.get(input.fileId);
        if (!entry) {
            throw new DocumentVerificationRequiredError(
                'Файл не проверялся: сначала вызовите gfile_verify',
            );
        }
        // Лимит кругов исчерпан: новых проверок нет, поэтому правка после последнего круга
        // не блокирует выдачу — файл выдаётся с замечаниями последнего отчёта.
        if (entry.rounds >= this.maxRounds) return entry;
        if (entry.verifiedVersion !== input.currentVersion) {
            throw new DocumentVerificationRequiredError('Файл изменён и требует проверки');
        }
        return entry;
    }
}
