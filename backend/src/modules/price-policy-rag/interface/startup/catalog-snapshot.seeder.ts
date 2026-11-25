import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { SeedCatalogSnapshotUseCase } from '../../application/use-cases/seed-catalog-snapshot.use-case';

/** При старте сервера заливает каталог из снимка, если таблицы каталога пусты. */
@Injectable()
export class CatalogSnapshotSeeder implements OnApplicationBootstrap {
    constructor(
        private readonly seedCatalog: SeedCatalogSnapshotUseCase,
        private readonly logger: PinoLogger,
    ) {
        this.logger.setContext(CatalogSnapshotSeeder.name);
    }

    async onApplicationBootstrap(): Promise<void> {
        const startedAt = Date.now();
        try {
            const result = await this.seedCatalog.execute();
            if (result.status === 'skipped') {
                this.logger.debug({ reason: result.reason }, 'Catalog snapshot seed skipped');
                return;
            }
            this.logger.info(
                {
                    counts: result.counts,
                    hasEmbeddings: result.hasEmbeddings,
                    durationMs: Date.now() - startedAt,
                },
                'Catalog snapshot seeded',
            );
        } catch (err: unknown) {
            this.logger.error({ err }, 'Catalog snapshot seed failed');
        }
    }
}
