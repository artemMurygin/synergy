import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { CATALOG_EDITOR_QUEUE_NAME } from './catalog-editor-queue.constants';

// Подключение к Redis - в общем QueueRootModule; здесь только очередь редактора каталога.
@Module({
    imports: [BullModule.registerQueue({ name: CATALOG_EDITOR_QUEUE_NAME })],
    exports: [BullModule],
})
export class CatalogEditorQueueModule {}
