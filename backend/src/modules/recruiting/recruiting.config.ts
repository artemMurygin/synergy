import { defineModuleConfig } from '../../shared/config/define-module-config';
import type { ChatModelSetting } from '../../shared/llm';

/** Модель специалиста: диалог и сбор плана, без глубоких рассуждений. */
const SPECIALIST_MODEL: ChatModelSetting = {
    name: 'anthropic/claude-haiku-5.5',
    provider: 'openrouter',
    reasoningEffort: 'low',
    promptCache: true,
};

/** Модель оценщика резюме: структурный вывод по пачке, вердикты нужны точные. */
const EVALUATOR_MODEL: ChatModelSetting = {
    name: 'anthropic/claude-sonnet-5.5',
    provider: 'openrouter',
    reasoningEffort: 'low',
    promptCache: true,
};

/**
 * Настройки модуля recruiting. Доступы тестового этапа — константы в
 * `infrastructure/test-credentials.ts` и `infrastructure/hh/hh-test-token.ts`. Профильных различий нет.
 */
export const recruitingConfig = defineModuleConfig({
    base: {
        specialistModel: SPECIALIST_MODEL,
        evaluatorModel: EVALUATOR_MODEL,
        /** Резюме на один LLM-вызов оценки. */
        batchSize: 10,
        /** Наибольшее число резюме для записи в одной задаче. */
        targetMax: 200,
        /** Потолок просмотренных резюме (глубина выдачи hh). */
        maxViewedCap: 2000,
        /** Резюме просматривается не больше `target * defaultViewedPerTarget`, если не задано иное. */
        defaultViewedPerTarget: 20,
        /** Попытки шага отбора при временных сбоях (BullMQ). */
        stepAttempts: 5,
        stepBackoffMs: 30_000,
        /** Повторы запроса к hh при 5xx и сетевых сбоях. */
        hhRetries: 3,
        hhRetryDelayMs: 1000,
        hhBaseUrl: 'https://api.hh.ru',
        /** Предел размера ответа инструмента специалиста, символов. */
        toolResponseMaxChars: 12000,
    },
    development: {},
    production: {},
});
