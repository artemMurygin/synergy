import { describe, expect, it } from 'vitest';
import {
    DICTIONARY_META,
    canDeleteOrganisation,
    canDeleteProject,
    formatEdited,
    impactEntityOf,
    impactSummary,
    needsImpact,
    swapOrder,
    toggleGroup,
} from '../../../../../static/catalog-editor/reference-model.js';

const entries = [
    { id: 1, sortOrder: 10 },
    { id: 2, sortOrder: 20 },
    { id: 3, sortOrder: 30 },
];

describe('swapOrder', () => {
    it('вниз: два соседних значения обмениваются порядком', () => {
        expect(swapOrder(entries, 1, 'down')).toEqual([
            { id: 1, sortOrder: 20 },
            { id: 2, sortOrder: 10 },
        ]);
    });

    it('вверх: порядок учитывает сортировку, а не позицию во входном массиве', () => {
        const shuffled = [entries[2], entries[0], entries[1]];
        expect(swapOrder(shuffled, 3, 'up')).toEqual([
            { id: 3, sortOrder: 20 },
            { id: 2, sortOrder: 30 },
        ]);
    });

    it('у края или для неизвестного id - null', () => {
        expect(swapOrder(entries, 1, 'up')).toBeNull();
        expect(swapOrder(entries, 3, 'down')).toBeNull();
        expect(swapOrder(entries, 99, 'down')).toBeNull();
    });

    it('равные порядки: пара всё равно получает разные значения', () => {
        const pair = swapOrder(
            [
                { id: 1, sortOrder: 0 },
                { id: 2, sortOrder: 0 },
            ],
            1,
            'down',
        );
        expect(pair).not.toBeNull();
        expect(pair?.[0].sortOrder).not.toBe(pair?.[1].sortOrder);
    });
});

describe('toggleGroup', () => {
    it('включает и выключает группу, сохраняя канонический порядок', () => {
        expect(toggleGroup(['offline'], 'distance')).toEqual(['distance', 'offline']);
        expect(toggleGroup(['distance', 'offline'], 'distance')).toEqual(['offline']);
        expect(toggleGroup(undefined, 'part_time')).toEqual(['part_time']);
    });
});

describe('needsImpact', () => {
    it('название и порядок значения справочника, название организации - да', () => {
        expect(needsImpact({ entity: 'dictionary', field: 'name' })).toBe(true);
        expect(needsImpact({ entity: 'dictionary', field: 'sortOrder' })).toBe(true);
        expect(needsImpact({ entity: 'organisation', field: 'name' })).toBe(true);
    });

    it('код, группы и проекты документы не меняют - нет', () => {
        expect(needsImpact({ entity: 'dictionary', field: 'code' })).toBe(false);
        expect(needsImpact({ entity: 'dictionary', field: 'groups' })).toBe(false);
        expect(needsImpact({ entity: 'project', field: 'name' })).toBe(false);
    });
});

describe('impactEntityOf', () => {
    it('справочники -> вид домена, организация как есть', () => {
        expect(impactEntityOf({ entity: 'dictionary', dictionary: 'study-formats' })).toBe(
            'study_format',
        );
        expect(impactEntityOf({ entity: 'dictionary', dictionary: 'program-levels' })).toBe(
            'program_level',
        );
        expect(impactEntityOf({ entity: 'organisation' })).toBe('organisation');
    });
});

describe('impactSummary', () => {
    it('суммирует программы и курсы', () => {
        expect(impactSummary({ programs: 230, courses: 15 })).toEqual({
            programs: 230,
            courses: 15,
            total: 245,
        });
    });
});

describe('удаление', () => {
    it('организацию можно удалить только без программ и курсов', () => {
        expect(canDeleteOrganisation({ programsCount: 0, coursesCount: 0 })).toBe(true);
        expect(canDeleteOrganisation({ programsCount: 0, coursesCount: 2 })).toBe(false);
    });

    it('проект - только без программ; значение справочника - без использований', () => {
        expect(canDeleteProject({ programsCount: 0 })).toBe(true);
        expect(canDeleteProject({ programsCount: 1 })).toBe(false);
    });
});

describe('formatEdited', () => {
    const now = new Date(2026, 11, 3, 15, 0);
    it('нет отметки - null', () => {
        expect(formatEdited(null, null, now)).toBeNull();
    });
    it('сегодня и вчера', () => {
        expect(
            formatEdited('Иванова А.', new Date(2026, 11, 3, 11, 20).toISOString(), now),
        ).toEqual({
            author: 'Иванова А.',
            when: 'сегодня, 11:20',
        });
        expect(formatEdited(null, new Date(2026, 11, 2, 18, 5).toISOString(), now)).toEqual({
            author: null,
            when: 'вчера, 18:05',
        });
    });
    it('давно - дата', () => {
        expect(formatEdited('П', new Date(2026, 10, 20, 9, 0).toISOString(), now)?.when).toBe(
            '20.11.2026, 09:00',
        );
    });
});

describe('DICTIONARY_META', () => {
    it('четыре справочника; группы только у форм', () => {
        expect(Object.keys(DICTIONARY_META)).toEqual([
            'study-formats',
            'program-levels',
            'admission-bases',
            'course-kinds',
        ]);
        expect(DICTIONARY_META['study-formats'].groups).toBe(true);
        expect(DICTIONARY_META['program-levels'].groups).toBe(false);
    });
});
