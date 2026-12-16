import { Injectable, type OnModuleInit } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { BrandCatalogReaderPort } from '../../domain/ports/brand-catalog-reader.port';
import { InstalledFontsPort } from '../../domain/ports/installed-fonts.port';

/**
 * Проверка бренда при старте: каталог (нет файла или поле неверно — backend не стартует)
 * и шрифты в системе (нет — предупреждение в логе, старт продолжается).
 */
@Injectable()
export class BrandStartupCheck implements OnModuleInit {
    constructor(
        private readonly reader: BrandCatalogReaderPort,
        private readonly fonts: InstalledFontsPort,
        private readonly logger: PinoLogger,
    ) {}

    async onModuleInit(): Promise<void> {
        const catalog = await this.reader.read();
        const families = [catalog.fonts.display, catalog.fonts.body];
        try {
            const availability = await this.fonts.check(families);
            if (availability.state === 'missing') {
                this.logger.warn(
                    { missingFamilies: availability.missingFamilies },
                    'Brand fonts are not installed: rendering of documents and PDF export will be inaccurate',
                );
            } else if (availability.state === 'unknown') {
                this.logger.warn({ families }, 'Brand fonts availability cannot be checked');
            }
        } catch (error) {
            this.logger.warn({ err: error, families }, 'Brand fonts check failed');
        }
    }
}
