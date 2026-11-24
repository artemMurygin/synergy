import { SHEETS_QA_CONFIG } from '../sheets-qa/sheets-qa.config';

/** Настройки поиска по каталогу программ и курсов. Секреты остаются в env. */
export const PRICE_POLICY_RAG_CONFIG = {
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
} as const;

/** Настройки агента каталога (capability `catalog`). */
export const CATALOG_AGENT_CONFIG = {
    /** Модель та же, что у sheets-qa. */
    model: SHEETS_QA_CONFIG.model,
    /** LangGraph recursion limit. */
    maxSteps: 10,
    /** Тайм-аут обёртки на один вопрос, мс. */
    timeoutMs: 45_000,
} as const;
