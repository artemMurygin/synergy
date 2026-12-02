import { describe, expect, it } from 'vitest';
import { CATALOG_AGENT_SYSTEM_PROMPT as PROMPT } from './catalog-agent-prompt';
import { ABBREVIATIONS_PROMPT } from '../../../../shared/glossary/abbreviations';

const section = (title: string): string => {
    const start = PROMPT.indexOf(`${title}\n`);
    expect(start).toBeGreaterThanOrEqual(0);
    const rest = PROMPT.slice(start + title.length);
    const next = rest.search(/\n\n[^\n-][^\n]*:\n/);
    return next === -1 ? rest : rest.slice(0, next);
};

describe('CATALOG_AGENT_SYSTEM_PROMPT: Данные списка', () => {
    const list = section('Данные списка:');

    it('выдаётся только по структурной просьбе и описывает форму строки', () => {
        expect(list).toContain('структурно');
        expect(list).toContain('{"id","title","group","values"');
    });

    it('правило group: уровень программы и «Курсы»', () => {
        expect(list).toContain('details.level');
        expect(list).toContain('«Курсы»');
        expect(list).toMatch(/Уровня среди values нет/);
    });

    it('перечисляет ключи values программы', () => {
        for (const k of [
            'organisation',
            'government_support',
            'direction',
            'direction_code',
            'specialization',
            'profile',
            'qualification_diploma',
            'notes',
            'durations',
            'formats',
            'admission_bases',
            'offer_notes',
            'price',
        ]) {
            expect(list).toContain(k);
        }
    });

    it('перечисляет ключи values курса', () => {
        expect(list).toMatch(/курса[^\n]*organisation, course_info, formats, price/);
        expect(list).toMatch(/course_info[^\n]*subtitle/);
    });

    it('велит склеивать списки через «, » в одну строку', () => {
        expect(list).toMatch(
            /formats[^\n]*durations[^\n]*admission_bases[^\n]*offer_notes[^\n]*«, »/,
        );
        expect(list).toMatch(/Значения[^\n]*(строк|число|true)/);
    });

    it('переносит значения без изменений, без прочерков и «нет данных»', () => {
        expect(list).toContain('без изменений');
        expect(list).toContain('«нет данных»');
        expect(list).toMatch(/прочерк/);
    });
});

describe('CATALOG_AGENT_SYSTEM_PROMPT: Данные карточки', () => {
    const card = section('Данные карточки:');

    it('описывает форму поля и господдержку форматом flag', () => {
        expect(card).toMatch(/"label","value","format"/);
        expect(card).toMatch(/"format":"flag"/);
    });

    it('велит вызывать get_details с fields "all" на «все сведения»', () => {
        expect(PROMPT).toMatch(/все сведения[^\n]*get_details[^\n]*fields:"all"/);
    });

    it('описывает форму props ProgramCard одной JSON-строкой', () => {
        expect(card).toContain('ProgramCard');
        expect(card).toContain('одну JSON-строку');
        for (const k of ['title', 'subtitle', 'fields', 'sections', 'text'])
            expect(card).toContain(k);
        expect(card).toContain('id');
        expect(card).toMatch(/без пересказа/);
        expect(card).toMatch(/заполненные/);
    });

    it('сохраняет блок «Записи:»', () => {
        expect(PROMPT).toContain('«Записи:»');
    });
});

describe('CATALOG_AGENT_SYSTEM_PROMPT: Подходящие курсы и formats_short', () => {
    const list = section('Данные списка:');

    it('курсы из related_courses идут группой «Подходящие курсы» последней', () => {
        expect(list).toContain('related_courses');
        expect(list).toContain('«Подходящие курсы»');
        expect(list).toMatch(/«Подходящие курсы»[^\n]*последн/);
    });

    it('курсы не выводятся только при прямом отказе', () => {
        expect(list).toMatch(/Не выводи их, только если[^\n]*курсы не нужны/);
    });

    it('ключ values formats_short у программы и курса', () => {
        expect(list).toMatch(/программы:[^\n]*formats_short/);
        expect(list).toMatch(/курса:[^\n]*formats_short/);
    });
});

describe('CATALOG_AGENT_SYSTEM_PROMPT: заголовки секций карточки', () => {
    const card = section('Данные карточки:');

    it('задаёт точные заголовки «Стоимость» и «Документы»', () => {
        expect(card).toContain('«Стоимость»');
        expect(card).toContain('«Документы»');
        expect(card).toContain('prices');
        expect(card).toContain('admission_documents');
    });
});

describe('CATALOG_AGENT_SYSTEM_PROMPT: сокращения', () => {
    it('содержит словарь сокращений', () => {
        expect(PROMPT).toContain(ABBREVIATIONS_PROMPT);
    });
});
