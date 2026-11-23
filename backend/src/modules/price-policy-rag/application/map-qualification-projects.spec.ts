import { describe, expect, it } from 'vitest';

import type { QualificationProjectRow } from '../domain/catalog-plan';
import type { SourceGrid } from '../domain/catalog-source';
import qualificationGridJson from './fixtures/qualification.grid.json';
import { linkQualificationProject, mapQualificationProjects } from './map-qualification-projects';
import { parseQualificationSheet } from './parse-sheet';
import { createSequentialIdGenerator } from './test-doubles';

const qualificationGrid: SourceGrid = qualificationGridJson;

function project(id: string, faculty: string | null, name: string): QualificationProjectRow {
    return {
        id,
        faculty,
        name,
        introSpeech: null,
        price: null,
        paymentOptions: null,
        duration: null,
        presentation: null,
        curriculum: null,
        brief: null,
        notes: null,
    };
}

describe('mapQualificationProjects', () => {
    const records = parseQualificationSheet(qualificationGrid);
    const { rows, warnings } = mapQualificationProjects(records, createSequentialIdGenerator());

    it('создаёт строку на запись с 11 полями', () => {
        expect(rows).toHaveLength(records.length);
        const first = rows[0];
        expect(first).toMatchObject({
            id: 'id-1',
            faculty: 'ФАКУЛЬТЕТ ПЕДАГОГИКИ',
            name: 'Комьюнити-менеджмент',
            price: 80000,
            paymentOptions: 'Единовременно или в рассрочку',
            duration: '3 мес',
        });
        expect(Object.keys(first).sort()).toEqual(
            [
                'id',
                'faculty',
                'name',
                'introSpeech',
                'price',
                'paymentOptions',
                'duration',
                'presentation',
                'curriculum',
                'brief',
                'notes',
            ].sort(),
        );
    });

    it('пустые значения -> null, дробная цена как число', () => {
        const third = rows[2];
        expect(third.price).toBe(75000.5);
        expect(third.paymentOptions).toBeNull();
        expect(third.presentation).toBeNull();
        expect(rows[1].brief).toBeNull();
    });

    it('«Демо-доступ» нигде не попадает в строки', () => {
        const dump = JSON.stringify([rows, warnings]);
        expect(dump).not.toContain('Логин');
        expect(dump).not.toContain('Пароль');
        expect(dump).not.toContain('demo@example.com');
    });

    it('нечисловая цена -> price null, текст в notes и предупреждение price', () => {
        const grid: SourceGrid = {
            rows: [
                qualificationGrid.rows[0],
                qualificationGrid.rows[1].map((cell, index) =>
                    index === 3 ? { value: '10 000 $', links: [] } : cell,
                ),
            ],
        };
        const result = mapQualificationProjects(
            parseQualificationSheet(grid),
            createSequentialIdGenerator(),
        );
        expect(result.rows[0].price).toBeNull();
        expect(result.rows[0].notes).toContain('цена: 10 000 $');
        expect(result.warnings).toEqual([{ kind: 'price', value: '10 000 $', sourceIds: [] }]);
    });
});

describe('linkQualificationProject', () => {
    const designPm = project('p1', 'Факультет Дизайна', 'Графический дизайнер');
    const otherPm = project('p2', 'Факультет Маркетинга', 'Графический дизайнер');

    it('совпадение по факультету без адреса (м.)', () => {
        const result = linkQualificationProject(
            {
                projectName: 'Графический дизайнер',
                faculty: 'ФАКУЛЬТЕТ ДИЗАЙНА м. Сокол Ленинградский проспект, 80Г',
            },
            [otherPm, designPm],
        );
        expect(result).toEqual({ projectId: 'p1' });
    });

    it('адрес через « г. »', () => {
        const result = linkQualificationProject(
            { projectName: ' графический  дизайнер ', faculty: 'Факультет дизайна г. Москва' },
            [otherPm, designPm],
        );
        expect(result).toEqual({ projectId: 'p1' });
    });

    it('единственный проект связывается без проверки факультета', () => {
        expect(
            linkQualificationProject({ projectName: 'Графический дизайнер', faculty: null }, [
                designPm,
            ]),
        ).toEqual({ projectId: 'p1' });
        expect(
            linkQualificationProject({ projectName: 'Графический дизайнер', faculty: 'Другой' }, [
                designPm,
            ]),
        ).toEqual({ projectId: 'p1' });
    });

    it('несколько проектов и нет факультета -> «нет факультета»', () => {
        expect(
            linkQualificationProject({ projectName: 'Графический дизайнер', faculty: null }, [
                designPm,
                otherPm,
            ]),
        ).toEqual({ projectId: null, reason: 'нет факультета' });
    });

    it('несколько проектов, факультет не совпал -> «факультет не совпал»', () => {
        expect(
            linkQualificationProject(
                { projectName: 'Графический дизайнер', faculty: 'Факультет Права м. Сокол' },
                [designPm, otherPm],
            ),
        ).toEqual({ projectId: null, reason: 'факультет не совпал' });
    });

    it('подстрока не используется: факультет проекта внутри факультета программы не совпадает', () => {
        const short = project('p3', 'Дизайна', 'Графический дизайнер');
        expect(
            linkQualificationProject(
                { projectName: 'Графический дизайнер', faculty: 'Факультет Дизайна м. Сокол' },
                [short, otherPm],
            ),
        ).toEqual({ projectId: null, reason: 'факультет не совпал' });
    });

    it('нет проекта с таким названием -> «нет проекта»', () => {
        expect(
            linkQualificationProject({ projectName: 'Менеджер', faculty: 'X' }, [designPm]),
        ).toEqual({ projectId: null, reason: 'нет проекта' });
    });

    it('название не указано -> связи и причины нет', () => {
        expect(linkQualificationProject({ projectName: null, faculty: 'X' }, [designPm])).toEqual({
            projectId: null,
        });
    });
});
