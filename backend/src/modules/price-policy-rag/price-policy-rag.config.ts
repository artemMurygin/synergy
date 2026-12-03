import { defineModuleConfig } from '../../shared/config/define-module-config';

/** Настройки поиска по каталогу программ и курсов. Секреты остаются в env; профильных различий нет. */
export const PRICE_POLICY_RAG_CONFIG = defineModuleConfig({
    base: {
        /** Модель эмбеддингов (размерность вектора 1536); CLI `catalog-load` берёт её отсюда. */
        embeddingModel: 'openai/text-embedding-3-small',
        /** Модель реранкинга. */
        rerankModel: 'cohere/rerank-v3.5',
        /** Таймаут эмбеддинга запроса; при превышении поиск идёт только по BM25. */
        embeddingTimeoutMs: 2500,
        /** Таймаут реранкинга; при превышении остаётся порядок RRF. */
        rerankTimeoutMs: 3000,
        /** Сколько символов summary документа уходит в реранкер. */
        rerankDocumentChars: 2000,
        /** Сколько кандидатов после RRF попадает в реранкинг. */
        rerankCandidates: 30,
        /** Размер выдачи BM25-ветки. */
        bm25Candidates: 40,
        /** Размер выдачи векторной ветки. */
        vectorCandidates: 40,
        /** Константа k в RRF. */
        rrfK: 60,
        /** Бюджет размера ответа инструмента агента, символов. */
        maxToolResponseChars: 12_000,
        /** Бюджет ответа get_details при fields="all" (одна запись, все разделы), символов. */
        maxDetailsAllResponseChars: 20_000,
        /** Предел длины notes и offer_notes в карточке выдачи, символов. */
        cardNotesMaxChars: 200,
        /** Сколько подходящих курсов к высшему образованию возвращает поиск. */
        relatedCoursesLimit: 5,
        /** Сколько ближайших курсов показать, если порог не прошёл ни один или нет реранкинга. */
        relatedCoursesFallbackLimit: 3,
        /** Порог близости реранкера для подходящих курсов (предварительно, подбор - задача 11.4). */
        relatedCoursesMinScore: 0.3,
        /** Тайм-аут подбора подходящих курсов; сбой не влияет на основную выдачу. */
        relatedCoursesTimeoutMs: 3000,
        /** TTL кеша справочников каталога в памяти (D12): правки редактора видны поиску не позже этого срока. */
        dictionaryCacheTtlMs: 30_000,
    },
    development: {},
    production: {},
});

/** Настройки агента каталога (capability `catalog`). */
export const CATALOG_AGENT_CONFIG = {
    model: {
        name: 'anthropic/claude-haiku-5.5',
        provider: 'openrouter',
        reasoningEffort: 'low',
        promptCache: true,
    },
    /** LangGraph recursion limit. */
    maxSteps: 10,
    /** Тайм-аут обёртки на один вопрос, мс. */
    timeoutMs: 45_000,
} as const;
