export interface SeedPasswordEntry {
    userId: string;
    login: string;
    fullName?: string;
    email?: string;
    temporaryPassword: string;
}

export interface SeedPasswordBatch {
    createdAt: string;
    updatedAt: string;
    passwords: SeedPasswordEntry[];
}

export function mergeSeedPasswords(
    existing: SeedPasswordBatch | null,
    added: readonly SeedPasswordEntry[],
    now: Date,
): SeedPasswordBatch {
    const timestamp = now.toISOString();
    const addedUserIds = new Set(added.map((entry) => entry.userId));
    const kept = (existing?.passwords ?? []).filter((entry) => !addedUserIds.has(entry.userId));
    return {
        createdAt: existing?.createdAt ?? timestamp,
        updatedAt: timestamp,
        passwords: [...kept, ...added],
    };
}
