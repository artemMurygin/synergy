import type { SeedInput } from './seed-users.use-case';

export abstract class SeedInputSourcePort {
    abstract load(): Promise<SeedInput>;
}
