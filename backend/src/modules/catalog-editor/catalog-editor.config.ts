import { defineModuleConfig } from '../../shared/config/define-module-config';

/** Настройки редактора каталога. Секреты и Redis остаются в env. Профильных различий нет. */
export const CATALOG_EDITOR_CONFIG = defineModuleConfig({
    base: {
        /** Размер партии массовой пересборки документов: каждая партия - отдельная транзакция (D13). */
        rebuildBatchSize: 50,
        /** Задержка задачи `refresh-embeddings`: правки подряд сливаются в один расчёт (D8), мс. */
        embeddingsDelayMs: 5_000,
        /** Попыток расчёта эмбеддингов. */
        embeddingsAttempts: 5,
        /** Начальная задержка экспоненциального повтора расчёта эмбеддингов, мс. */
        embeddingsBackoffMs: 30_000,
        /** Попыток пересборки документов. */
        rebuildAttempts: 3,
        /** Начальная задержка экспоненциального повтора пересборки, мс. */
        rebuildBackoffMs: 10_000,
        /** Число одновременных задач воркера (статически в `@Processor`). */
        concurrency: 1,
    },
    development: {},
    production: {},
});
