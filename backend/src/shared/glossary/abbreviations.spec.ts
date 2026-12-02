import { describe, expect, it } from 'vitest';
import { ABBREVIATION_GROUPS, ABBREVIATIONS_PROMPT } from './abbreviations';

describe('abbreviations glossary', () => {
    it('keeps every group and term unique', () => {
        const terms = ABBREVIATION_GROUPS.flatMap((group) => group.entries.map((e) => e.term));
        expect(new Set(terms).size).toBe(terms.length);
        expect(ABBREVIATION_GROUPS.map((g) => g.title)).toEqual([
            'Уровни образования',
            'Формы и форматы обучения',
            'Учебные заведения корпорации',
            'Сотрудники',
            'Сокращения в CRM',
            'Другие определения',
        ]);
    });

    it('lists terms with their meaning in the prompt', () => {
        expect(ABBREVIATIONS_PROMPT).toContain('- БАК — Бакалавриат');
        expect(ABBREVIATIONS_PROMPT).toContain(
            '- ПВДр — Программа выходного дня с трудоустройством от Университета',
        );
        expect(ABBREVIATIONS_PROMPT).toContain('- НДЗ/НД — Недозвон');
        expect(ABBREVIATIONS_PROMPT).toContain(
            '- ВАИ — Васильев Артем Игоревич, ректор Университета Синергия',
        );
        expect(ABBREVIATIONS_PROMPT).toContain('Сокращения в CRM:');
        expect(ABBREVIATIONS_PROMPT).toContain('- ЦИ — Центр Интеллекта');
        expect(ABBREVIATIONS_PROMPT).toContain('- КЦ — Колл-центр');
        expect(ABBREVIATIONS_PROMPT).toContain('- Квал — Проект «Квалификация»');
    });

    it('tells the model to ask about an unknown abbreviation and to respect case', () => {
        expect(ABBREVIATIONS_PROMPT).toMatch(/нет в словаре[^.\n]*уточни у пользователя/i);
        expect(ABBREVIATIONS_PROMPT).toMatch(/регистр/i);
    });

    it('contains every entry of the glossary', () => {
        for (const group of ABBREVIATION_GROUPS) {
            for (const entry of group.entries) {
                expect(ABBREVIATIONS_PROMPT).toContain(`- ${entry.term} — ${entry.meaning}`);
            }
        }
        expect(ABBREVIATION_GROUPS.flatMap((g) => g.entries)).toHaveLength(55);
    });
});
