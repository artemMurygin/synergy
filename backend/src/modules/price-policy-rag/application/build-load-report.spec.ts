import { describe, expect, it } from 'vitest';
import { catalogDictionariesFromSeed } from '../domain/catalog-dictionaries';

import {
    CATALOG_TABLE_NAMES,
    type CatalogPlan,
    type CatalogWarning,
    type ProgramExamRow,
} from '../domain/catalog-plan';
import { buildLoadReport, formatReportSummary, type LoadReportInput } from './build-load-report';
import { buildCatalogPlan } from './build-catalog-plan';
import coursesGridJson from './fixtures/courses.grid.json';
import programsGridJson from './fixtures/programs.grid.json';
import qualificationGridJson from './fixtures/qualification.grid.json';
import { mapQualificationProjects } from './map-qualification-projects';
import { parseQualificationSheet, parseSheet } from './parse-sheet';
import { COURSES_SHEET, PROGRAMS_SHEET } from './sheet-specs';
import { createSequentialIdGenerator, emptyTableCounts } from './test-doubles';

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

function input(overrides: Partial<LoadReportInput> = {}): LoadReportInput {
    return {
        mode: 'dry-run',
        startedAt: '2026-11-22T10:00:00.000Z',
        plan: emptyPlan(),
        sourceCounts: { programRows: 0, courseRows: 0, glueGroups: 0 },
        validation: { errors: [], warnings: [] },
        ...overrides,
    };
}

function warning(kind: CatalogWarning['kind'], value: string, sourceId: string): CatalogWarning {
    return { kind, value, sourceIds: [sourceId] };
}

describe('buildLoadReport: счётчики', () => {
    it('даёт по каждой таблице CATALOG_TABLE_NAMES план, а в пробном прогоне written = null', () => {
        const plan: CatalogPlan = {
            ...emptyPlan(),
            organisations: [{ id: 'o1', name: 'A', notes: null }],
            searchDocuments: [
                { ownerType: 'course', ownerId: 'c', summary: 's', contentHash: 'h' },
                { ownerType: 'course', ownerId: 'd', summary: 's', contentHash: 'h' },
            ],
        };
        const report = buildLoadReport(input({ plan }));
        expect(Object.keys(report.tables)).toEqual([...CATALOG_TABLE_NAMES]);
        expect(report.tables.organisation).toEqual({ planned: 1, written: null });
        expect(report.tables.search_documents).toEqual({ planned: 2, written: null });
        expect(report.tables.programs).toEqual({ planned: 0, written: null });
    });

    it('считает program_exams: план и запись, в JSON и консольной сводке', () => {
        const exam = (kind: 'required' | 'audition'): ProgramExamRow => ({
            id: kind,
            programId: 'p',
            admissionBaseCode: null,
            kind,
            text: 't',
        });
        const plan: CatalogPlan = {
            ...emptyPlan(),
            programExams: [exam('required'), exam('audition')],
        };
        const report = buildLoadReport(
            input({ mode: 'load', plan, written: { ...emptyTableCounts(), program_exams: 2 } }),
        );
        expect(report.tables.program_exams).toEqual({ planned: 2, written: 2 });
        expect((JSON.parse(JSON.stringify(report)) as typeof report).tables.program_exams).toEqual({
            planned: 2,
            written: 2,
        });
        expect(formatReportSummary(report)).toMatch(/program_exams\s+2\s+2/);
    });

    it('в реальном прогоне добавляет записано', () => {
        const written = { ...emptyTableCounts(), organisation: 1 };
        const report = buildLoadReport(
            input({
                mode: 'load',
                written,
                plan: { ...emptyPlan(), organisations: [{ id: 'o', name: 'A', notes: null }] },
            }),
        );
        expect(report.tables.organisation).toEqual({ planned: 1, written: 1 });
        expect(report.tables.courses.written).toBe(0);
        expect(report.mode).toBe('load');
        expect(report.startedAt).toBe('2026-11-22T10:00:00.000Z');
    });
});

describe('buildLoadReport: сверка', () => {
    it('581 строка = 581 программа, расхождение 0', () => {
        const programs = Array.from({ length: 581 }, (_, index) => ({
            id: `p${String(index)}`,
            sourceId: `ПРГ-${String(index)}`,
            organisationId: null,
            levelCode: null,
            hasGovernmentSupport: false,
            specialization: null,
            direction: null,
            profile: null,
            faculty: null,
            directionCode: null,
            qualificationDiploma: null,
            qualificationProjectId: null,
            productPresentation: null,
            curriculum: null,
            programInfoId: null,
            notes: null,
        }));
        const report = buildLoadReport(
            input({
                plan: { ...emptyPlan(), programs },
                sourceCounts: { programRows: 581, courseRows: 0, glueGroups: 0 },
            }),
        );
        expect(report.reconciliation.programs).toEqual({ sourceRows: 581, inPlan: 581, diff: 0 });
    });

    it('курсы: 1197 строк, 460 групп склейки и 460 курсов в плане', () => {
        const courses = Array.from({ length: 460 }, (_, index) => ({
            id: `c${String(index)}`,
            sourceIds: [`КРС-${String(index)}`],
            organisationId: null,
            kindCode: null,
            name: 'Курс',
            direction: null,
            document: null,
            curriculum: null,
            productPresentation: null,
            courseInfoId: null,
            notes: null,
        }));
        const report = buildLoadReport(
            input({
                plan: { ...emptyPlan(), courses },
                sourceCounts: { programRows: 0, courseRows: 1197, glueGroups: 460 },
            }),
        );
        expect(report.reconciliation.courses).toEqual({
            sourceRows: 1197,
            inPlan: 460,
            glueGroups: 460,
            diff: 0,
        });
    });

    it('расхождение считается как план минус источник', () => {
        const report = buildLoadReport(
            input({ sourceCounts: { programRows: 2, courseRows: 0, glueGroups: 3 } }),
        );
        expect(report.reconciliation.programs.diff).toBe(-2);
        expect(report.reconciliation.courses.diff).toBe(-3);
    });
});

describe('buildLoadReport: нераспознанные значения', () => {
    it('группирует по виду: значение, число вхождений, ID строк', () => {
        const report = buildLoadReport(
            input({
                validation: {
                    errors: [],
                    warnings: [
                        warning('price', '15 000-60 000', 'КРС-0001'),
                        warning('price', '15 000-60 000', 'КРС-0002'),
                        warning('price', 'по запросу', 'КРС-0003'),
                        warning('level', 'Неизвестный', 'ПРГ-0001'),
                    ],
                },
            }),
        );
        const price = report.unrecognized.find((group) => group.kind === 'price');
        expect(price?.total).toBe(3);
        expect(price?.values).toEqual([
            { value: '15 000-60 000', count: 2, sourceIds: ['КРС-0001', 'КРС-0002'] },
            { value: 'по запросу', count: 1, sourceIds: ['КРС-0003'] },
        ]);
        expect(report.unrecognized.map((group) => group.kind)).toEqual(['price', 'level']);
    });

    it('оставляет не больше 10 ID строк, но считает все вхождения', () => {
        const warnings = Array.from({ length: 15 }, (_, index) =>
            warning('format', 'Странная', `КРС-${String(index + 1).padStart(4, '0')}`),
        );
        const report = buildLoadReport(input({ validation: { errors: [], warnings } }));
        const entry = report.unrecognized[0].values[0];
        expect(entry.count).toBe(15);
        expect(entry.sourceIds).toHaveLength(10);
        expect(entry.sourceIds[0]).toBe('КРС-0001');
    });

    it('не дублирует один ID строки в списке', () => {
        const report = buildLoadReport(
            input({
                validation: {
                    errors: [],
                    warnings: [warning('price', 'x', 'КРС-1'), warning('price', 'x', 'КРС-1')],
                },
            }),
        );
        expect(report.unrecognized[0].values[0]).toEqual({
            value: 'x',
            count: 2,
            sourceIds: ['КРС-1'],
        });
    });
});

describe('buildLoadReport: остальное', () => {
    it('переносит конфликты склейки, ошибки и итог эмбеддингов', () => {
        const conflicts = [
            {
                name: 'Курс',
                subgroups: [
                    { price: '1', duration: 'a', sourceIds: ['КРС-1'] },
                    { price: '2', duration: 'a', sourceIds: ['КРС-2'] },
                ],
            },
        ];
        const errors = [{ rule: 'hours', message: 'плохие часы', sourceIds: ['КРС-1'] }];
        const embeddings = { reused: 1, computed: 2, remaining: 3, totalTokens: 40 };
        const report = buildLoadReport(
            input({
                glue: { conflicts },
                validation: { errors, warnings: [] },
                embeddings,
            }),
        );
        expect(report.glueConflicts).toEqual(conflicts);
        expect(report.errors).toEqual(errors);
        expect(report.embeddings).toEqual(embeddings);
    });

    it('без эмбеддингов (пробный прогон) поле равно null', () => {
        expect(buildLoadReport(input()).embeddings).toBeNull();
    });

    it('отчёт по qualification.grid.json не содержит «Логин» и «fake-password»', () => {
        const part = mapQualificationProjects(
            parseQualificationSheet(qualificationGridJson),
            createSequentialIdGenerator(),
        );
        const plan: CatalogPlan = { ...emptyPlan(), qualificationProjects: part.rows };
        const report = buildLoadReport(
            input({
                plan,
                validation: { errors: [], warnings: part.warnings },
            }),
        );
        const text = JSON.stringify(report) + formatReportSummary(report);
        expect(plan.qualificationProjects.length).toBeGreaterThan(0);
        expect(text).not.toContain('Логин');
        expect(text).not.toContain('fake-password');
    });

    it('полный отчёт по всем фикстурам сериализуется и не содержит секретов', () => {
        const { plan, glue } = buildCatalogPlan(
            {
                programs: parseSheet(programsGridJson, PROGRAMS_SHEET),
                courses: parseSheet(coursesGridJson, COURSES_SHEET),
                qualification: parseQualificationSheet(qualificationGridJson),
            },
            createSequentialIdGenerator(),
            catalogDictionariesFromSeed(),
        );
        const report = buildLoadReport(
            input({
                plan,
                glue,
                sourceCounts: {
                    programRows: plan.programs.length,
                    courseRows: glue.groups.reduce((sum, group) => sum + group.records.length, 0),
                    glueGroups: glue.groups.length,
                },
                validation: { errors: [], warnings: plan.warnings },
            }),
        );
        const text = JSON.stringify(report);
        expect(text).not.toContain('Логин');
        expect(text).not.toContain('fake-password');
        expect(report.reconciliation.programs.diff).toBe(0);
        expect(report.reconciliation.courses.diff).toBe(0);
    });
});

describe('formatReportSummary', () => {
    it('печатает режим, таблицу счётчиков, сверку, топ нераспознанных, ошибки и эмбеддинги', () => {
        const report = buildLoadReport(
            input({
                mode: 'load',
                written: emptyTableCounts(),
                sourceCounts: { programRows: 1, courseRows: 2, glueGroups: 2 },
                validation: {
                    errors: [{ rule: 'hours', message: 'плохие часы', sourceIds: ['КРС-1'] }],
                    warnings: [warning('price', '15 000-60 000', 'КРС-0001')],
                },
                embeddings: { reused: 1, computed: 2, remaining: 0, totalTokens: 40 },
            }),
        );
        const text = formatReportSummary(report);
        expect(text).toContain('load');
        expect(text).toContain('organisation');
        expect(text).toContain('search_documents');
        expect(text).toContain('Программы: в листе 1, в плане 0');
        expect(text).toContain('15 000-60 000');
        expect(text).toContain('КРС-0001');
        expect(text).toContain('плохие часы');
        expect(text).toContain('переиспользовано 1');
        expect(text).toContain('посчитано 2');
    });

    it('показывает не больше 10 значений на вид', () => {
        const warnings = Array.from({ length: 14 }, (_, index) =>
            warning('format', `значение-${String(index)}`, `КРС-${String(index)}`),
        );
        const text = formatReportSummary(
            buildLoadReport(input({ validation: { errors: [], warnings } })),
        );
        expect(text).toContain('значение-9');
        expect(text).not.toContain('значение-10');
        expect(text).toContain('ещё 4');
    });
});
