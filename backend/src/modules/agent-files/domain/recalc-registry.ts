import type { RecalcReport } from './recalc-report';

/** Последний пересчёт по имени файла; изменённый после пересчёта файл (другой хэш) = непересчитанный. */
export class RecalcRegistry {
    private readonly entries = new Map<string, { contentHash: string; report: RecalcReport }>();

    record(name: string, contentHash: string, report: RecalcReport): void {
        this.entries.set(name, { contentHash, report });
    }

    lookup(name: string, contentHash: string): RecalcReport | null {
        const entry = this.entries.get(name);
        return entry?.contentHash === contentHash ? entry.report : null;
    }
}
