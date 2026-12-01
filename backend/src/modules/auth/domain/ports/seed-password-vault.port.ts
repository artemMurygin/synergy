import type { SeedPasswordBatch, SeedPasswordEntry } from '../seed-password';

export abstract class SeedPasswordVaultPort {
    abstract isConfigured(): boolean;
    abstract store(entries: readonly SeedPasswordEntry[], now: Date): Promise<{ total: number }>;
    abstract claim(): Promise<SeedPasswordBatch>;
}
