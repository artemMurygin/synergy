import type { ManifestProgram } from './manifest';

/** Итог по одной строке манифеста из результата пачки. */
export interface BatchEntry {
    readonly manifestId: string;
    /** Перенесено: ПРГ-NNNN. */
    readonly programId?: string;
    /** Отброшено: причина. */
    readonly dropReason?: string;
}

export interface CoverageReport {
    readonly transferred: { manifestId: string; programId: string }[];
    readonly dropped: { manifestId: string; reason: string }[];
    readonly unparsed: ManifestProgram[];
    /** Записи пачки, которых нет в манифесте. */
    readonly unknown: string[];
    /** Строки манифеста, записанные в пачке более одного раза. */
    readonly duplicates: string[];
    /** Неразобранные + неизвестные + повторные; должно быть 0. */
    readonly discrepancy: number;
}

/** Отчёт о покрытии (D4): манифест × результат пачки -> перенесено / отброшено с причиной / не разобрано. */
export function buildCoverageReport(
    manifest: readonly ManifestProgram[],
    entries: readonly BatchEntry[],
): CoverageReport {
    const known = new Set(manifest.map((p) => p.id));
    const byId = new Map<string, BatchEntry>();
    const duplicates = new Set<string>();
    const unknown = new Set<string>();
    for (const entry of entries) {
        if (!known.has(entry.manifestId)) {
            unknown.add(entry.manifestId);
        } else if (byId.has(entry.manifestId)) {
            duplicates.add(entry.manifestId);
        } else {
            byId.set(entry.manifestId, entry);
        }
    }
    const transferred: CoverageReport['transferred'] = [];
    const dropped: CoverageReport['dropped'] = [];
    const unparsed: ManifestProgram[] = [];
    for (const program of manifest) {
        const entry = byId.get(program.id);
        if (entry?.programId) transferred.push({ manifestId: program.id, programId: entry.programId });
        else if (entry?.dropReason) dropped.push({ manifestId: program.id, reason: entry.dropReason });
        else unparsed.push(program);
    }
    return {
        transferred,
        dropped,
        unparsed,
        unknown: [...unknown],
        duplicates: [...duplicates],
        discrepancy: unparsed.length + unknown.size + duplicates.size,
    };
}
