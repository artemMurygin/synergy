import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import type { CatalogPlan, CourseRow, ProgramRow } from './catalog-plan';
import {
    ADMISSION_BASE_SEED_NAMES,
    COURSE_KIND_SEED_NAMES,
    PROGRAM_LEVEL_SEED_NAMES,
    STUDY_FORMAT_SEED_NAMES,
} from './catalog-dictionary-seed';
import {
    catalogDictionariesFromSeed,
    createCatalogDictionaries,
    type CatalogDictionaries,
} from './catalog-dictionaries';
import { buildSearchDocuments as buildWith, contentHashOf } from './search-document';

const SEED_DICTIONARIES = catalogDictionariesFromSeed();

function buildSearchDocuments(
    plan: CatalogPlan,
    dictionaries: CatalogDictionaries = SEED_DICTIONARIES,
): ReturnType<typeof buildWith> {
    return buildWith(plan, dictionaries);
}

const SEED_PATH = join(process.cwd(), 'db/migrations/048_catalog_dictionaries.sql');

function seedPairs(table: string): [string, string][] {
    const sql = readFileSync(SEED_PATH, 'utf8');
    const match = new RegExp(`INSERT INTO ${table} \\(code, name\\) VALUES([\\s\\S]*?);`).exec(sql);
    if (!match) throw new Error(`В seed нет INSERT INTO ${table}`);
    return [...match[1].matchAll(/\(\s*'([^']+)'\s*,\s*'([^']+)'\s*\)/g)].map((m) => [m[1], m[2]]);
}

function emptyPlan(): CatalogPlan {
    return {
        organisations: [],
        qualificationProjects: [],
        programInfos: [],
        programs: [],
        programOffers: [],
        offerPrices: [],
        programExams: [],
        courseInfos: [],
        courses: [],
        courseOffers: [],
        coursePrices: [],
        searchDocuments: [],
        warnings: [],
    };
}

const PROGRAM: ProgramRow = {
    id: 'p1',
    sourceId: 'ПРГ-0001',
    organisationId: 'o1',
    levelCode: 'БАК',
    hasGovernmentSupport: false,
    specialization: null,
    direction: 'Экономика',
    profile: 'Финансы',
    faculty: 'Факультет экономики',
    directionCode: '38.03.01',
    qualificationDiploma: null,
    qualificationProjectId: null,
    productPresentation: null,
    curriculum: null,
    programInfoId: 'pi1',
    notes: 'Проф. СПО: секретная заметка',
};

const COURSE: CourseRow = {
    id: 'c1',
    sourceIds: ['КРС-0001'],
    organisationId: 'o1',
    kindCode: 'ПК',
    name: 'Python с нуля',
    direction: null,
    document: 'Удостоверение',
    curriculum: null,
    productPresentation: null,
    courseInfoId: 'ci1',
    notes: 'Промо: секретная заметка курса',
};

function samplePlan(): CatalogPlan {
    return {
        ...emptyPlan(),
        organisations: [{ id: 'o1', name: 'Синергия', notes: null }],
        programInfos: [
            {
                id: 'pi1',
                about: 'Описание программы',
                teachers: null,
                disciplines: 'Математика',
                practice: null,
                careers: null,
                alumni: null,
                studyProcess: null,
                graduation: null,
                teachingCareer: null,
                advantages: 'Сильная команда',
                extra: null,
                facilities: null,
                freshmanKit: null,
                academicDegree: 'Бакалавр',
                goals: null,
            },
        ],
        programs: [PROGRAM],
        // порядок вариантов намеренно перепутан: итог должен идти по seed
        programOffers: [
            {
                id: 'po2',
                programId: 'p1',
                studyFormatCode: 'distance',
                admissionBaseCode: 'grade11',
                duration: '4 года',
                notes: null,
            },
            {
                id: 'po1',
                programId: 'p1',
                studyFormatCode: 'pko',
                admissionBaseCode: 'grade11',
                duration: null,
                notes: null,
            },
        ],
        offerPrices: [
            { id: 'x1', offerId: 'po2', period: 'first_year', kind: 'standard', amount: 82404.5 },
            { id: 'x2', offerId: 'po2', period: 'next_years', kind: 'standard', amount: 100000 },
            { id: 'x3', offerId: 'po1', period: 'first_year', kind: 'standard', amount: 1234567 },
        ],
        courseInfos: [
            {
                id: 'ci1',
                about: 'Описание курса',
                advantages: null,
                studyProcess: 'Видеоуроки',
                disciplines: null,
                audience: null,
                practice: null,
                teachers: null,
                goals: null,
                alumni: null,
                admissionDocuments: null,
                faq: 'Вопрос-ответ',
            },
        ],
        courses: [COURSE],
        courseOffers: [
            {
                id: 'co2',
                courseId: 'c1',
                tariff: 'premium',
                studyFormatCode: 'course_online',
                duration: '3 мес.',
                hours: 72,
                notes: null,
            },
            {
                id: 'co1',
                courseId: 'c1',
                tariff: 'default',
                studyFormatCode: 'course_do',
                duration: null,
                hours: null,
                notes: null,
            },
        ],
        coursePrices: [
            { id: 'y1', courseOfferId: 'co2', kind: 'full', amount: 50000 },
            { id: 'y2', courseOfferId: 'co2', kind: 'installment', amount: 4200 },
            { id: 'y3', courseOfferId: 'co1', kind: 'full', amount: 15000 },
        ],
    };
}

const PROGRAM_SUMMARY = [
    'Программа: Экономика, профиль: Финансы',
    'Уровень: Бакалавриат',
    'Вуз: Синергия',
    'Направление: Экономика; код: 38.03.01',
    'Факультет: Факультет экономики',
    'Учёная степень: Бакалавр',
    'Варианты обучения:',
    '- ПКО — программа классического обучения, база 11 кл., цена 1 234 567 ₽',
    '- Очно-заочная (дистанционная) — ДО, база 11 кл., срок 4 года, цена 82 404,50–100 000 ₽',
    'Цены: от 82 404,50 до 1 234 567 ₽',
    'О программе: Описание программы',
    'Дисциплины: Математика',
    'Преимущества: Сильная команда',
].join('\n');

const COURSE_SUMMARY = [
    'Курс: Python с нуля',
    'Вид: Повышение квалификации',
    'Организация: Синергия',
    'Документ: Удостоверение',
    'Варианты:',
    '- ДО, цена 15 000 ₽',
    '- тариф Премиум, Онлайн, срок 3 мес., 72 ч, цена 50 000 ₽',
    'Цены: от 15 000 до 50 000 ₽',
    'О курсе: Описание курса',
    'Формат обучения: Видеоуроки',
    'Вопросы и ответы: Вопрос-ответ',
].join('\n');

describe('buildSearchDocuments', () => {
    it('собирает точный summary программы: пустые строки опущены, варианты по порядку seed, суммы с пробелами', () => {
        const docs = buildSearchDocuments(samplePlan());
        const doc = docs.find((item) => item.ownerType === 'program' && item.ownerId === 'p1');
        expect(doc?.summary).toBe(PROGRAM_SUMMARY);
    });

    it('собирает точный summary курса: тариф default не выводится, тарифы по-русски, цены только full', () => {
        const docs = buildSearchDocuments(samplePlan());
        const doc = docs.find((item) => item.ownerType === 'course' && item.ownerId === 'c1');
        expect(doc?.summary).toBe(COURSE_SUMMARY);
    });

    it('notes программы и курса в summary не входят', () => {
        const all = buildSearchDocuments(samplePlan())
            .map((doc) => doc.summary)
            .join('\n');
        expect(all).not.toContain('секретная заметка');
    });

    it('опускает строку «Программа:» без названия', () => {
        const plan = {
            ...samplePlan(),
            programs: [{ ...PROGRAM, direction: null, specialization: null, profile: 'Финансы' }],
        };
        const doc = buildSearchDocuments(plan).find((item) => item.ownerType === 'program');
        expect(doc?.summary.startsWith('Уровень: Бакалавриат')).toBe(true);
        expect(doc?.summary).not.toContain('Программа:');
    });

    it('факультет без адреса: текст до « м. » / « г. »', () => {
        const withAddress = (faculty: string): string | undefined =>
            buildSearchDocuments({
                ...samplePlan(),
                programs: [{ ...PROGRAM, faculty }],
            }).find((item) => item.ownerType === 'program')?.summary;
        expect(withAddress('ФАКУЛЬТЕТ ДИЗАЙНА м. Сокол Ленинградский проспект, 80Г')).toContain(
            'Факультет: ФАКУЛЬТЕТ ДИЗАЙНА\n',
        );
        expect(withAddress('Факультет права г. Москва, ул. Мещанская')).toContain(
            'Факультет: Факультет права\n',
        );
    });

    it('строка «Цены:» только при нескольких различных суммах', () => {
        const plan = samplePlan();
        const single = buildSearchDocuments({
            ...plan,
            offerPrices: [
                { id: 'x1', offerId: 'po2', period: 'first_year', kind: 'standard', amount: 90000 },
                { id: 'x2', offerId: 'po2', period: 'next_years', kind: 'standard', amount: 90000 },
            ],
            coursePrices: [{ id: 'y3', courseOfferId: 'co1', kind: 'full', amount: 15000 }],
        });
        for (const doc of single) expect(doc.summary).not.toContain('Цены:');
        const program = single.find((item) => item.ownerType === 'program')?.summary;
        expect(program).toContain('цена 90 000 ₽');
    });

    it('идемпотентна: один план дважды даёт те же документы и хеши', () => {
        expect(buildSearchDocuments(samplePlan())).toEqual(buildSearchDocuments(samplePlan()));
    });

    it('contentHash документа равен contentHashOf(summary)', () => {
        for (const doc of buildSearchDocuments(samplePlan())) {
            expect(doc.contentHash).toBe(contentHashOf(doc.summary));
        }
    });

    it('даёт по документу на программу и курс, программы первыми', () => {
        const docs = buildSearchDocuments(samplePlan());
        expect(docs.map((doc) => [doc.ownerType, doc.ownerId])).toEqual([
            ['program', 'p1'],
            ['course', 'c1'],
        ]);
    });
});

describe('buildSearchDocuments: вступительные испытания (D4)', () => {
    function programSummary(exams: CatalogPlan['programExams']): string {
        const docs = buildSearchDocuments({ ...samplePlan(), programExams: exams });
        const doc = docs.find((item) => item.ownerType === 'program');
        if (!doc) throw new Error('нет документа программы');
        return doc.summary;
    }
    const exam = (
        id: string,
        admissionBaseCode: string | null,
        kind: 'required' | 'choice' | 'all' | 'audition',
        text: string,
    ): CatalogPlan['programExams'][number] => ({
        id,
        programId: 'p1',
        admissionBaseCode,
        kind,
        text,
    });

    it('блок стоит после «Цены:» и до разделов описания, строки упорядочены по базе и виду', () => {
        const summary = programSummary([
            exam('e6', null, 'audition', 'Творческий тур'),
            exam('e5', null, 'all', 'Профессиональное испытание'),
            exam('e4', 'vo', 'all', 'Тест ВО'),
            exam('e3', 'spo', 'all', 'Собеседование'),
            exam('e2', 'grade11', 'choice', 'Физика'),
            exam('e1', 'grade11', 'required', '1. Химия 36\n2. Биология 36'),
        ]);
        const block = [
            'Вступительные испытания:',
            '- 11 кл., обязательные: 1. Химия 36 2. Биология 36',
            '- 11 кл., по выбору: Физика',
            '- СПО: Собеседование',
            '- ВО: Тест ВО',
            '- любая база: Профессиональное испытание',
            '- прослушивание: Творческий тур',
        ].join('\n');
        expect(summary).toBe(PROGRAM_SUMMARY.replace('О программе:', `${block}\nО программе:`));
    });

    it('нет испытаний — нет блока, summary прежний', () => {
        expect(programSummary([])).toBe(PROGRAM_SUMMARY);
        expect(programSummary([])).not.toContain('Вступительные испытания');
    });

    it('испытания другой программы в документ не попадают', () => {
        const other = { ...exam('e1', 'vo', 'all', 'Чужое'), programId: 'p2' };
        expect(programSummary([other])).toBe(PROGRAM_SUMMARY);
    });

    it('«Нет экзаменов» выводится как обычное испытание без базы', () => {
        expect(programSummary([exam('e1', null, 'all', 'Нет экзаменов')])).toContain(
            'Вступительные испытания:\n- любая база: Нет экзаменов\nО программе:',
        );
    });

    it('хеш детерминирован и зависит от испытаний', () => {
        const exams = [exam('e1', 'spo', 'all', 'А')];
        const hashOf = (list: CatalogPlan['programExams']): string | undefined =>
            buildSearchDocuments({ ...samplePlan(), programExams: list }).find(
                (item) => item.ownerType === 'program',
            )?.contentHash;
        expect(hashOf(exams)).toBe(hashOf([...exams]));
        expect(hashOf(exams)).not.toBe(hashOf([]));
        expect(hashOf([])).toBe(contentHashOf(PROGRAM_SUMMARY));
    });

    it('программа без «Цены:» и без описания: блок идёт после вариантов', () => {
        const plan = samplePlan();
        const summary = buildSearchDocuments({
            ...plan,
            programInfos: [],
            programs: [{ ...plan.programs[0], programInfoId: null }],
            offerPrices: [],
            programExams: [exam('e1', 'vo', 'all', 'Тест')],
        }).find((item) => item.ownerType === 'program')?.summary;
        expect(summary?.endsWith('\nВступительные испытания:\n- ВО: Тест')).toBe(true);
    });
});

describe('contentHashOf', () => {
    it('нормализует переводы строк и хвостовые пробелы', () => {
        expect(contentHashOf('a \r\nb')).toBe(contentHashOf('a\nb'));
        expect(contentHashOf('a\t\nb  ')).toBe(contentHashOf('a\nb'));
    });

    it('SHA-256 hex в нижнем регистре', () => {
        expect(contentHashOf('abc')).toBe(
            'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
        );
    });

    it('различает разный текст', () => {
        expect(contentHashOf('a')).not.toBe(contentHashOf('b'));
    });
});

describe('имена справочников', () => {
    it.each([
        ['program_levels', PROGRAM_LEVEL_SEED_NAMES],
        ['admission_bases', ADMISSION_BASE_SEED_NAMES],
        ['study_formats', STUDY_FORMAT_SEED_NAMES],
        ['course_kinds', COURSE_KIND_SEED_NAMES],
    ])('%s совпадают с seed 048', (table, names) => {
        const seed = seedPairs(table);
        expect(Object.entries(names)).toEqual(seed);
    });
});

describe('buildSearchDocuments: справочники из параметра', () => {
    const renamed = (): CatalogDictionaries => {
        const base = SEED_DICTIONARIES;
        return createCatalogDictionaries({
            programLevels: base.programLevels.map((v) =>
                v.code === 'БАК' ? { ...v, name: 'Бакалавр (новое)' } : v,
            ),
            // порядок форм меняется: pko уходит после hybrid
            studyFormats: base.studyFormats.map((v) =>
                v.code === 'pko' ? { ...v, name: 'ПКО (новое)', sortOrder: 999 } : v,
            ),
            admissionBases: base.admissionBases.map((v) =>
                v.code === 'grade11' ? { ...v, name: 'Одиннадцатый' } : v,
            ),
            courseKinds: base.courseKinds.map((v) =>
                v.code === 'ПК' ? { ...v, name: 'Повышение (новое)' } : v,
            ),
        });
    };

    it('берёт названия уровня, вида курса, формы и основы из справочников', () => {
        const program =
            buildSearchDocuments(samplePlan(), renamed()).find((d) => d.ownerType === 'program')
                ?.summary ?? '';
        expect(program).toContain('Уровень: Бакалавр (новое)');
        expect(program).toContain('ПКО (новое)');
        expect(program).not.toContain('ПКО — программа классического обучения');
        expect(program).toContain('база Одиннадцатый');
    });

    it('порядок вариантов следует sortOrder справочника', () => {
        const base = buildSearchDocuments(samplePlan()).find((d) => d.ownerType === 'program');
        const changed = buildSearchDocuments(samplePlan(), renamed()).find(
            (d) => d.ownerType === 'program',
        );
        expect(changed?.contentHash).not.toBe(base?.contentHash);
        const variantLines = (s: string): string[] =>
            s.split('\n').filter((l) => l.startsWith('- ') && l.includes('цена'));
        expect(variantLines(changed?.summary ?? '').at(-1)).toContain('ПКО (новое)');
    });
});
