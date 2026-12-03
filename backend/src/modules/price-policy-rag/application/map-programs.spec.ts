import { describe, expect, it } from 'vitest';
import {
    catalogDictionariesFromSeed,
    createCatalogDictionaries,
} from '../domain/catalog-dictionaries';

import type { SourceCell, SourceGrid, SourceRecord } from '../domain/catalog-source';
import programsGridJson from './fixtures/programs.grid.json';
import type { ProgramOfferRow } from '../domain/catalog-plan';
import { mapPrograms, type ProgramsPart } from './map-programs';
import { OrganisationRegistry } from './organisation-registry';
import { parseSheet } from './parse-sheet';
import { PROGRAMS_SHEET } from './sheet-specs';
import { createSequentialIdGenerator } from './test-doubles';

const programsGrid: SourceGrid = programsGridJson;

const LABELS: Record<string, string> = {
    'program.prof_spo': 'Профессия СПО',
    'program.addon.po': 'Доп. ПО',
    'program.accreditation_note': 'Аккредитация',
    'program.admission_note': 'Поступление',
    'program.addon.dpo': 'Доп. ДПО',
    'program.format_note': 'Формат',
    'program.material.presentation': 'Презентация клиенту',
    'offer.pko.grade11.note': 'Примечание к цене',
    'offer.pvo_mixed.grade11.duration_with_po': 'Срок с ПО',
    'offer.distance.job_guarantee_surcharge': 'Гарантия трудоустройства (доплата)',
    'offer.hybrid.vo.price': 'Цена по семестрам',
};

/** Запись из пар «ID поля -> значение»; порядок ключей = порядок колонок. */
function record(sourceId: string, values: Record<string, string>): SourceRecord {
    const cells = new Map<string, SourceCell>();
    for (const [fieldId, value] of Object.entries(values)) {
        cells.set(fieldId, { value, links: [] });
    }
    return { sourceId, cells, labels: new Map(Object.entries(LABELS)) };
}

const SEED = catalogDictionariesFromSeed();

function run(records: SourceRecord[], registry?: OrganisationRegistry): ProgramsPart {
    const ids = createSequentialIdGenerator();
    return mapPrograms(records, [], ids, registry ?? new OrganisationRegistry(ids), SEED);
}

const BASE = {
    'org.name': 'Вуз',
    'program.level': 'БАК',
    'program.direction': 'Дизайн',
};

describe('mapPrograms: программы и нормализация', () => {
    it('поля программы по маппингу', () => {
        const part = run([
            record('ПРГ-1', {
                'org.name': 'МТИ',
                'program.level': 'БАК',
                'program.state_support': '+',
                'program.specialty': 'Спец',
                'program.direction': 'Направление',
                'program.profile': 'Профиль',
                'program.faculty': 'Факультет',
                'program.direction_code': '2002-03-09',
                'program.qualification': 'Бакалавр',
            }),
        ]);
        expect(part.programs).toHaveLength(1);
        expect(part.programs[0]).toMatchObject({
            sourceId: 'ПРГ-1',
            levelCode: 'БАК',
            hasGovernmentSupport: true,
            specialization: 'Спец',
            direction: 'Направление',
            profile: 'Профиль',
            faculty: 'Факультет',
            directionCode: '09.03.02',
            qualificationDiploma: 'Бакалавр',
            qualificationProjectId: null,
            notes: null,
        });
        expect(part.organisations.rows().map((row) => row.name)).toEqual(['МТИ']);
        expect(part.programs[0].organisationId).toBe(part.organisations.rows()[0].id);
    });

    it('господдержка false без «+»; пустые значения -> null', () => {
        const part = run([
            record('ПРГ-1', { ...BASE, 'program.state_support': '', 'program.profile': '-' }),
        ]);
        expect(part.programs[0].hasGovernmentSupport).toBe(false);
        expect(part.programs[0].profile).toBeNull();
    });

    it('прочий код направления как есть + предупреждение direction_code', () => {
        const part = run([
            record('ПРГ-7', { ...BASE, 'program.direction_code': '13.03.02/ 38.03.01' }),
        ]);
        expect(part.programs[0].directionCode).toBe('13.03.02/ 38.03.01');
        expect(part.warnings).toContainEqual({
            kind: 'direction_code',
            value: '13.03.02/ 38.03.01',
            sourceIds: ['ПРГ-7'],
        });
    });

    it('неизвестный уровень -> null, предупреждение level и текст в notes', () => {
        const part = run([record('ПРГ-2', { ...BASE, 'program.level': 'Аспирантура?' })]);
        expect(part.programs[0].levelCode).toBeNull();
        expect(part.warnings).toContainEqual({
            kind: 'level',
            value: 'Аспирантура?',
            sourceIds: ['ПРГ-2'],
        });
        expect(part.programs[0].notes).toContain('Аспирантура?');
    });

    it('notes: 7 колонок в порядке листа, подпись из шапки', () => {
        const part = run([
            record('ПРГ-3', {
                ...BASE,
                'program.prof_spo': 'a',
                'program.addon.po': 'b',
                'program.accreditation_note': 'c',
                'program.admission_note': 'd',
                'program.addon.dpo': 'e',
                'program.format_note': 'f',
                'program.material.presentation': 'g',
            }),
        ]);
        expect(part.programs[0].notes).toBe(
            [
                'Профессия СПО: a',
                'Доп. ПО: b',
                'Аккредитация: c',
                'Поступление: d',
                'Доп. ДПО: e',
                'Формат: f',
                'Презентация клиенту: g',
            ].join('\n'),
        );
    });

    it('notes: «Презентация клиенту» сохраняет URL ссылки ячейки (правило 9)', () => {
        const base = record('ПРГ-4', { ...BASE, 'program.material.presentation': 'ИП' });
        const cells = new Map(base.cells);
        cells.set('program.material.presentation', {
            value: 'ИП',
            links: [{ text: 'ИП', url: 'https://x/ip.pdf' }],
        });
        const row: SourceRecord = { ...base, cells };
        const part = run([row]);
        expect(part.programs[0].notes).toBe('Презентация клиенту: ИП: https://x/ip.pdf');
    });

    it('организации: общий реестр, org_about -> setNotes', () => {
        const ids = createSequentialIdGenerator();
        const registry = new OrganisationRegistry(ids);
        const part = mapPrograms(
            [
                record('ПРГ-1', {
                    'org.name': 'МТИ',
                    'program.direction': 'a',
                    'content.org_about': 'О вузе',
                }),
                record('ПРГ-2', { 'org.name': 'МТИ', 'program.direction': 'b' }),
                record('ПРГ-3', { 'org.name': '', 'program.direction': 'c' }),
            ],
            [],
            ids,
            registry,
            SEED,
        );
        expect(registry.rows()).toHaveLength(1);
        expect(registry.rows()[0].notes).toBe('О вузе');
        expect(part.programs[0].organisationId).toBe(part.programs[1].organisationId);
        expect(part.programs[2].organisationId).toBeNull();
    });

    it('program_info: 15 разделов, одинаковые наборы — одна запись, пустые -> null', () => {
        const sections = {
            'content.about': 'О программе',
            'content.teachers': 'Преподаватели',
            'program.academic_degree': 'Степень',
            'content.goals': 'Цели',
        };
        const part = run([
            record('ПРГ-1', { ...BASE, ...sections }),
            record('ПРГ-2', { ...BASE, ...sections }),
            record('ПРГ-3', { ...BASE, 'content.about': 'Другое' }),
            record('ПРГ-4', { ...BASE, 'content.about': ' ', 'content.teachers': '-' }),
        ]);
        expect(part.programInfos).toHaveLength(2);
        expect(part.programInfos[0]).toMatchObject({
            about: 'О программе',
            teachers: 'Преподаватели',
            academicDegree: 'Степень',
            goals: 'Цели',
            disciplines: null,
            freshmanKit: null,
        });
        expect(Object.keys(part.programInfos[0])).toHaveLength(16);
        expect(part.programs[0].programInfoId).toBe(part.programs[1].programInfoId);
        expect(part.programs[2].programInfoId).not.toBe(part.programs[0].programInfoId);
        expect(part.programs[3].programInfoId).toBeNull();
    });

    it('программа без специальности и направления -> предупреждение untitled_program', () => {
        const part = run([record('ПРГ-9', { 'org.name': 'Вуз', 'program.profile': 'П' })]);
        expect(part.warnings).toContainEqual({
            kind: 'untitled_program',
            value: 'ПРГ-9',
            sourceIds: ['ПРГ-9'],
        });
        expect(part.programs).toHaveLength(1);
    });

    it('связь с проектом «Квалификация»: причина в предупреждении', () => {
        const ids = createSequentialIdGenerator();
        const projects = [
            {
                id: 'p1',
                faculty: 'Факультет Дизайна',
                name: 'Дизайнер',
                introSpeech: null,
                price: null,
                paymentOptions: null,
                duration: null,
                presentation: null,
                curriculum: null,
                brief: null,
                notes: null,
            },
        ];
        const part = mapPrograms(
            [
                record('ПРГ-1', { ...BASE, 'program.addon.qualification_project': 'Дизайнер' }),
                record('ПРГ-2', { ...BASE, 'program.addon.qualification_project': 'Нет такого' }),
            ],
            projects,
            ids,
            new OrganisationRegistry(ids),
            SEED,
        );
        expect(part.programs[0].qualificationProjectId).toBe('p1');
        expect(part.programs[1].qualificationProjectId).toBeNull();
        expect(part.warnings).toContainEqual({
            kind: 'qualification_link',
            value: 'нет проекта',
            sourceIds: ['ПРГ-2'],
        });
    });
});

describe('mapPrograms: варианты и цены', () => {
    it('вариант по цене без флага (distance/grade11)', () => {
        const part = run([
            record('ПРГ-1', {
                ...BASE,
                'offer.distance.grade11.available': '',
                'offer.distance.grade11.price_first_year': '100 000',
            }),
        ]);
        expect(part.programOffers).toHaveLength(1);
        expect(part.programOffers[0]).toMatchObject({
            studyFormatCode: 'distance',
            admissionBaseCode: 'grade11',
            duration: null,
            notes: null,
        });
        expect(part.offerPrices).toMatchObject([
            {
                offerId: part.programOffers[0].id,
                period: 'first_year',
                kind: 'standard',
                amount: 100000,
            },
        ]);
    });

    it('флаг «11 кл» создаёт вариант без цен; пустая пара — нет варианта', () => {
        const part = run([
            record('ПРГ-1', {
                ...BASE,
                'offer.distance_tutor.grade11.available': '11 кл',
                'offer.pko.grade9.available': '',
                'offer.pko.grade9.price_first_year': '-',
            }),
        ]);
        expect(part.programOffers.map((o) => [o.studyFormatCode, o.admissionBaseCode])).toEqual([
            ['distance_tutor', 'grade11'],
        ]);
        expect(part.offerPrices).toHaveLength(0);
    });

    it('форма без базы: tf со сроком и ценой; флаг формы вариант не создаёт', () => {
        const part = run([
            record('ПРГ-1', {
                ...BASE,
                'offer.pko.available': 'Да',
                'offer.tf.price_first_year': '50 000',
                'offer.tf.duration': '1 год',
            }),
        ]);
        expect(part.programOffers).toHaveLength(1);
        expect(part.programOffers[0]).toMatchObject({
            studyFormatCode: 'tf',
            admissionBaseCode: null,
            duration: '1 год',
        });
        expect(part.offerPrices).toMatchObject([
            { period: 'first_year', kind: 'standard', amount: 50000 },
        ]);
    });

    it('4 вида цен -> offer_prices', () => {
        const part = run([
            record('ПРГ-1', {
                ...BASE,
                'offer.pko.grade11.price_first_year': '1 000',
                'offer.pko.grade11.price_next_years': '2 000',
                'offer.pko.grade11.price_first_year_job_guarantee': '3 000',
                'offer.pko.grade11.price_next_years_job_guarantee': '4 000',
            }),
        ]);
        expect(part.offerPrices.map((p) => [p.period, p.kind, p.amount])).toEqual([
            ['first_year', 'standard', 1000],
            ['next_years', 'standard', 2000],
            ['first_year', 'job_guarantee', 3000],
            ['next_years', 'job_guarantee', 4000],
        ]);
    });

    it('точка как разделитель тысяч', () => {
        const part = run([
            record('ПРГ-1', { ...BASE, 'offer.pko.grade11.price_first_year': '130.000' }),
        ]);
        expect(part.offerPrices[0].amount).toBe(130000);
    });

    it('цена в долларах: нет строки цены, notes варианта и предупреждение price', () => {
        const part = run([
            record('ПРГ-5', {
                ...BASE,
                'offer.pko.grade11.available': 'Да',
                'offer.pko.grade11.price_first_year': '10 000 $',
            }),
        ]);
        expect(part.offerPrices).toHaveLength(0);
        expect(part.programOffers[0].notes).toBe('цена: 10 000 $');
        expect(part.warnings).toContainEqual({
            kind: 'price',
            value: '10 000 $',
            sourceIds: ['ПРГ-5'],
        });
    });

    it('пояснение в скобках уходит в notes варианта', () => {
        const part = run([
            record('ПРГ-1', { ...BASE, 'offer.pko.grade11.price_first_year': '100 000 (за год)' }),
        ]);
        expect(part.offerPrices[0].amount).toBe(100000);
        expect(part.programOffers[0].notes).toBe('цена: за год');
    });

    it('hybrid/vo: цена в notes, строк цен нет', () => {
        const part = run([
            record('ПРГ-1', {
                ...BASE,
                'offer.hybrid.vo.available': 'Да',
                'offer.hybrid.vo.price': '7 сем - 90 000 8-й сем - 540 000',
            }),
        ]);
        expect(part.offerPrices).toHaveLength(0);
        expect(part.programOffers[0]).toMatchObject({
            studyFormatCode: 'hybrid',
            admissionBaseCode: 'vo',
        });
        expect(part.programOffers[0].notes).toBe('цена: 7 сем - 90 000 8-й сем - 540 000');
    });

    it('duration_with_po и note -> notes варианта по порядку колонок', () => {
        const part = run([
            record('ПРГ-1', {
                ...BASE,
                'offer.pvo_mixed.grade11.duration': '4 года',
                'offer.pvo_mixed.grade11.duration_with_po': '3 года',
                'offer.pvo_mixed.grade11.note': 'скидка',
            }),
        ]);
        expect(part.programOffers[0].duration).toBe('4 года');
        expect(part.programOffers[0].notes).toBe('Срок с ПО: 3 года\nпримечание: скидка');
    });

    it('duration_with_po без остальных данных пары вариант не создаёт', () => {
        const part = run([
            record('ПРГ-1', { ...BASE, 'offer.pvo_mixed.grade11.duration_with_po': '3 года' }),
        ]);
        expect(part.programOffers).toHaveLength(0);
    });

    it('доплата за гарантию distance -> notes всех вариантов distance, других форм нет', () => {
        const part = run([
            record('ПРГ-1', {
                ...BASE,
                'offer.pko.grade11.available': 'Да',
                'offer.distance.grade11.available': 'Да',
                'offer.distance.spo.available': 'Да',
                'offer.distance.job_guarantee_surcharge': 'плюс 40 000 ко всем годам',
            }),
        ]);
        const byForm = (form: string): ProgramOfferRow[] =>
            part.programOffers.filter((o) => o.studyFormatCode === form);
        expect(byForm('pko')[0].notes).toBeNull();
        expect(byForm('distance')).toHaveLength(2);
        for (const offer of byForm('distance')) {
            expect(offer.notes).toBe(
                'Гарантия трудоустройства (доплата): плюс 40 000 ко всем годам',
            );
        }
    });

    it('порядок вариантов как у колонок', () => {
        const part = run([
            record('ПРГ-1', {
                ...BASE,
                'offer.pvo_mixed.spo.available': 'Да',
                'offer.pko.vo.available': 'Да',
                'offer.pko.grade9.available': 'Да',
            }),
        ]);
        expect(
            part.programOffers.map((o) => `${o.studyFormatCode}/${String(o.admissionBaseCode)}`),
        ).toEqual(['pvo_mixed/spo', 'pko/vo', 'pko/grade9']);
    });
});

describe('mapPrograms: фикстура реальных строк', () => {
    const parsed = parseSheet(programsGrid, PROGRAMS_SHEET);
    const part = run(parsed.records);

    it('одна программа на запись, варианты ссылаются на программы', () => {
        expect(part.programs).toHaveLength(parsed.records.length);
        const programIds = new Set(part.programs.map((p) => p.id));
        expect(part.programOffers.every((o) => programIds.has(o.programId))).toBe(true);
        const offerIds = new Set(part.programOffers.map((o) => o.id));
        expect(part.offerPrices.every((p) => offerIds.has(p.offerId))).toBe(true);
        expect(part.offerPrices.every((p) => Number.isFinite(p.amount) && p.amount >= 0)).toBe(
            true,
        );
    });
});

describe('mapPrograms: коды уровней из справочников', () => {
    it('уровень вне переданного справочника -> предупреждение level, код null', () => {
        const ids = createSequentialIdGenerator();
        const dictionaries = createCatalogDictionaries({
            ...SEED,
            programLevels: SEED.programLevels.filter((v) => v.code !== 'БАК'),
        });
        const part = mapPrograms(
            [record('ПРГ-1', { ...BASE })],
            [],
            ids,
            new OrganisationRegistry(ids),
            dictionaries,
        );
        expect(part.programs[0].levelCode).toBeNull();
        expect(part.warnings).toContainEqual({ kind: 'level', value: 'БАК', sourceIds: ['ПРГ-1'] });
    });
});
