import type { SeedPasswordBatch, SeedPasswordEntry } from '../seed-password';

export abstract class SeedPasswordVaultPort {
    abstract store(entries: readonly SeedPasswordEntry[], now: Date): Promise<{ total: number }>;
    abstract claim(): Promise<SeedPasswordBatch>;
}
