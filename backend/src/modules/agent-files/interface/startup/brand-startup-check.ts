import { Injectable, type OnModuleInit } from '@nestjs/common';
import { BrandCatalogReaderPort } from '../../domain/ports/brand-catalog-reader.port';

/** Проверка каталога бренда при старте: нет файла или поле неверно — backend не стартует. */
@Injectable()
export class BrandStartupCheck implements OnModuleInit {
    constructor(private readonly reader: BrandCatalogReaderPort) {}

    async onModuleInit(): Promise<void> {
        await this.reader.read();
    }
}
