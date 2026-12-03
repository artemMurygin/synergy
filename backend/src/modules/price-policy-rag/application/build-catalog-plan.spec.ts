import { describe, expect, it } from 'vitest';
import { catalogDictionariesFromSeed } from '../domain/catalog-dictionaries';

import type { SourceGrid } from '../domain/catalog-source';
import { buildCatalogPlan, type ParsedSources } from './build-catalog-plan';
import coursesGridJson from './fixtures/courses.grid.json';
import programsGridJson from './fixtures/programs.grid.json';
import qualificationGridJson from './fixtures/qualification.grid.json';
import { parseQualificationSheet, parseSheet } from './parse-sheet';
import { COURSES_SHEET, PROGRAMS_SHEET } from './sheet-specs';
import { createSequentialIdGenerator } from './test-doubles';
import { validateCatalogPlan } from './validate-catalog-plan';

const programsGrid: SourceGrid = programsGridJson;
const coursesGrid: SourceGrid = coursesGridJson;
const qualificationGrid: SourceGrid = qualificationGridJson;

const SEED = catalogDictionariesFromSeed();

function parsedFixtures(): ParsedSources {
    return {
        programs: parseSheet(programsGrid, PROGRAMS_SHEET),
        courses: parseSheet(coursesGrid, COURSES_SHEET),
        qualification: parseQualificationSheet(qualificationGrid),
    };
}

describe('buildCatalogPlan на фикстурах', () => {
    const { plan, glue } = buildCatalogPlan(parsedFixtures(), createSequentialIdGenerator(), SEED);

    it('собирает строки всех таблиц и документы на каждую программу и курс', () => {
        expect(plan.programs.length).toBeGreaterThan(0);
        expect(plan.courses.length).toBeGreaterThan(0);
        expect(plan.organisations.length).toBeGreaterThan(0);
        expect(plan.qualificationProjects.length).toBeGreaterThan(0);
        expect(plan.searchDocuments).toHaveLength(plan.programs.length + plan.courses.length);
    });

    it('курсов в плане столько же, сколько групп склейки', () => {
        expect(plan.courses).toHaveLength(glue.groups.length);
    });

    it('план фикстур проходит валидацию без блокирующих ошибок', () => {
        expect(validateCatalogPlan(plan, SEED).errors).toEqual([]);
    });

    it('программы и курсы делят один реестр организаций: имена уникальны', () => {
        const names = plan.organisations.map((item) => item.name);
        expect(new Set(names).size).toBe(names.length);
    });

    it('один и тот же вход даёт те же summary и content_hash', () => {
        const again = buildCatalogPlan(parsedFixtures(), createSequentialIdGenerator(), SEED);
        expect(again.plan.searchDocuments).toEqual(plan.searchDocuments);
    });

    it('испытания программ собираются в programExams и привязаны к программам плана', () => {
        const programIds = new Set(plan.programs.map((program) => program.id));
        expect(plan.programExams.length).toBeGreaterThan(0);
        expect(plan.programExams.every((exam) => programIds.has(exam.programId))).toBe(true);
        expect(plan.programExams.every((exam) => exam.text.trim() === exam.text)).toBe(true);
    });

    it('неизвестные колонки листа попадают в предупреждения', () => {
        const parsed = parsedFixtures();
        const result = buildCatalogPlan(
            { ...parsed, programs: { ...parsed.programs, unknownColumns: ['mystery.col'] } },
            createSequentialIdGenerator(),
            SEED,
        );
        expect(result.plan.warnings).toContainEqual({
            kind: 'unknown_column',
            value: 'mystery.col',
            sourceIds: [],
        });
    });
});

describe('поисковые документы на фикстурах', () => {
    const { plan } = buildCatalogPlan(parsedFixtures(), createSequentialIdGenerator(), SEED);
    const summaryOf = (sourceId: string): string | undefined => {
        const program = plan.programs.find((item) => item.sourceId === sourceId);
        const course = plan.courses.find((item) => item.sourceIds.includes(sourceId));
        const ownerId = program?.id ?? course?.id;
        return plan.searchDocuments.find((doc) => doc.ownerId === ownerId)?.summary;
    };

    it('точный summary программы ПРГ-0557 (notes и материалы не входят)', () => {
        expect(summaryOf('ПРГ-0557')).toBe(
            [
                'Программа: Экономика, профиль: Мировая экономика и устойчивое развитие',
                'Уровень: Магистратура',
                'Вуз: Синергия Дубай',
                'Направление: Экономика; код: 38.03.01',
                'Варианты обучения:',
                '- ПКО — программа классического обучения, база ВО, срок 2 г, цена 1 260 000 ₽',
                '- Очно-заочная (дистанционная) — ДО, база ВО, срок 2 г 6 мес, цена 270 000 ₽',
                '- Гибридная, база ВО',
                'Цены: от 270 000 до 1 260 000 ₽',
            ].join('\n'),
        );
    });

    it('точный summary курса КРС-0001', () => {
        expect(summaryOf('КРС-0001')).toBe(
            [
                'Курс: Безопасность строительства',
                'Вид: Профессиональная переподготовка',
                'Организация: МТИ',
                'Направление: Строительство, энергетика, техносферная безопасность',
                'Документ: Диплом ПП',
                'Варианты:',
                '- тариф Базовый, срок 4 мес, 294 ч, цена 40 000 ₽',
                '- тариф Оптимальный, срок 4 мес, 300 ч, цена 50 000 ₽',
                '- тариф Премиум, срок 4 мес, 308 ч, цена 124 000 ₽',
                'Цены: от 40 000 до 124 000 ₽',
            ].join('\n'),
        );
    });
});
