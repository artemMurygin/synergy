import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { describe, expect, it } from 'vitest';
import { VOCAL_AI_AGENT_SYSTEM_PROMPT, VocalAiAgentCapability } from './vocal-ai-agent.capability';
import type { VocalAiToolsDeps } from './vocal-ai-tools';

const capability = new VocalAiAgentCapability({} as VocalAiToolsDeps, {} as BaseChatModel);

const TOOL_NAMES = [
    'vocal_ai_lookup',
    'vocal_ai_aggregate',
    'vocal_ai_search_calls',
    'vocal_ai_get_call',
];
const OLD_TOOL_NAMES = ['list_calls', 'get_call_stats', 'get_call_transcript'];

describe('VocalAiAgentCapability prompt and description', () => {
    it('names the four new tools in the prompt in the order lookup, aggregate, search_calls, get_call', () => {
        const positions = TOOL_NAMES.map((name) => VOCAL_AI_AGENT_SYSTEM_PROMPT.indexOf(name));
        expect(positions.every((p) => p >= 0)).toBe(true);
        expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    });

    it('forbids iterating over calls to compute statistics', () => {
        expect(VOCAL_AI_AGENT_SYSTEM_PROMPT).toMatch(/не перебирай звонки/i);
        expect(VOCAL_AI_AGENT_SYSTEM_PROMPT).toContain('vocal_ai_aggregate');
    });

    it('explains that several employees are a group and the breakdown is groupBy employee', () => {
        expect(VOCAL_AI_AGENT_SYSTEM_PROMPT).toMatch(/несколько сотрудников/i);
        expect(VOCAL_AI_AGENT_SYSTEM_PROMPT).toContain('groupBy employee');
    });

    it('says what to do on ambiguous and org_structure_missing', () => {
        expect(VOCAL_AI_AGENT_SYSTEM_PROMPT).toContain('ambiguous');
        expect(VOCAL_AI_AGENT_SYSTEM_PROMPT).toContain('org_structure_missing');
    });

    it('reminds about percentages and problem calls', () => {
        expect(VOCAL_AI_AGENT_SYSTEM_PROMPT).toMatch(/процент/i);
        expect(VOCAL_AI_AGENT_SYSTEM_PROMPT).toMatch(/проблемн/i);
    });

    it('метрику ищет по ключевому слову или аббревиатуре, а не по фразе', () => {
        expect(VOCAL_AI_AGENT_SYSTEM_PROMPT).toMatch(/ключев[а-яё]+ слов/i);
        expect(VOCAL_AI_AGENT_SYSTEM_PROMPT).toMatch(/аббревиатур/i);
        expect(VOCAL_AI_AGENT_SYSTEM_PROMPT).toMatch(/не по фраз/i);
        expect(VOCAL_AI_AGENT_SYSTEM_PROMPT).toContain('озвучивание');
    });

    it('выбирает метрики с scores > 0 и не архивные, одноимённые передаёт вместе в metricIds', () => {
        expect(VOCAL_AI_AGENT_SYSTEM_PROMPT).toContain('scores > 0');
        expect(VOCAL_AI_AGENT_SYSTEM_PROMPT).toMatch(/архивн/i);
        expect(VOCAL_AI_AGENT_SYSTEM_PROMPT).toMatch(
            /одноимённ[а-яё]+ метрик[а-яё]* разных проектов/i,
        );
        expect(VOCAL_AI_AGENT_SYSTEM_PROMPT).toContain('metricIds');
    });

    it('при сомнении в выборе метрики показывает кандидатов', () => {
        expect(VOCAL_AI_AGENT_SYSTEM_PROMPT).toMatch(/при сомнении[^.]*кандидат/i);
    });

    it.each([
        ['prompt', VOCAL_AI_AGENT_SYSTEM_PROMPT],
        ['description', capability.description],
    ])('does not mention removed tools in the %s', (_label, text) => {
        for (const old of OLD_TOOL_NAMES) expect(text).not.toContain(old);
    });

    it('mentions the new tools in the description', () => {
        for (const name of TOOL_NAMES) expect(capability.description).toContain(name);
    });

    it.each([
        ['prompt', VOCAL_AI_AGENT_SYSTEM_PROMPT],
        ['description', capability.description],
    ])('не обещает транскрипцию как данные в %s', (_label, text) => {
        expect(text).not.toMatch(/транскрипц/i);
    });

    it('предписывает ответ на просьбу показать расшифровку, запись или номер', () => {
        const p = VOCAL_AI_AGENT_SYSTEM_PROMPT;
        expect(p).toMatch(/расшифровк/i);
        expect(p).toMatch(/запис/i);
        expect(p).toMatch(/номер клиента/i);
        expect(p).toMatch(/недоступн/i);
        expect(p).toContain('callUrl');
        expect(p).toMatch(/доступ к проекту/i);
        expect(p).toContain('callUrl: null');
        expect(p).toMatch(/id звонка/i);
        expect(p).toMatch(/дословн/i);
    });

    it('для относительного периода требует get_current_time и даты в ответе', () => {
        const p = VOCAL_AI_AGENT_SYSTEM_PROMPT;
        expect(p).toContain('get_current_time');
        expect(p).toMatch(/относительн/i);
        expect(p).toMatch(/даты периода/i);
    });

    it('предупреждает о несвязанных сотрудниках и не подбирает id по ФИО', () => {
        const p = VOCAL_AI_AGENT_SYSTEM_PROMPT;
        expect(p).toContain('unlinked');
        expect(p).toContain('no_linked_employees');
        expect(p).toContain('employeeIds');
        expect(p).toMatch(/из поручения/i);
        expect(p).toMatch(/не подбирай.*по ФИО/i);
        expect(p).toContain('excludeMe');
    });

    it('период без года: последний начавшийся, текущая дата не из знаний, точные даты без изменений', () => {
        const p = VOCAL_AI_AGENT_SYSTEM_PROMPT;
        expect(p).toMatch(/если год не назван/i);
        expect(p).toMatch(/последн\S* (такой )?период.*уже начал/i);
        expect(p).toMatch(/не бери из своих знаний/i);
        expect(p).toMatch(/точные даты.*без изменений/i);
        expect(p).toMatch(/название месяца/i);
    });

    it('не подменяет несвязанного сотрудника найденным по ФИО и не утверждает, что звонков нет', () => {
        const p = VOCAL_AI_AGENT_SYSTEM_PROMPT;
        expect(p).toMatch(/не повторяй поиск по ФИО/i);
        expect(p).toMatch(/без явной просьбы пользователя/i);
        expect(p).toMatch(/не утверждай, что звонков нет/i);
    });

    it('описание capability упоминает get_current_time', () => {
        expect(capability.description).toContain('get_current_time');
    });
});
