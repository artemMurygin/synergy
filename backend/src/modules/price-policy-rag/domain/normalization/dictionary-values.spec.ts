import { describe, expect, it } from 'vitest';
import {
    isOfferFlagSet,
    mapCourseFormat,
    mapCourseKind,
    mapProgramLevel,
    parseStateSupport,
} from './dictionary-values';
import { CATALOG_DICTIONARY_CODES as CODES } from '../catalog-dictionary-seed';

describe('mapProgramLevel', () => {
    it('известный уровень -> код', () => {
        expect(mapProgramLevel('БАК', CODES.programLevels)).toEqual({ code: 'БАК' });
        expect(mapProgramLevel(' СПО ', CODES.programLevels)).toEqual({ code: 'СПО' });
    });
    it('неизвестный -> unknown, пусто -> null', () => {
        expect(mapProgramLevel('XYZ', CODES.programLevels)).toEqual({ unknown: 'XYZ' });
        expect(mapProgramLevel('', CODES.programLevels)).toBeNull();
    });
});

describe('mapCourseKind', () => {
    it('кириллическое МВА -> MBA', () => {
        expect(mapCourseKind('МВА', CODES.courseKinds)).toEqual({ code: 'MBA' });
        expect(mapCourseKind('MBA', CODES.courseKinds)).toEqual({ code: 'MBA' });
    });
    it('прочие коды', () => {
        expect(mapCourseKind('ПК', CODES.courseKinds)).toEqual({ code: 'ПК' });
        expect(mapCourseKind('мастер-класс', CODES.courseKinds)).toEqual({ code: 'мастер-класс' });
    });
    it('неизвестный и пусто', () => {
        expect(mapCourseKind('что-то', CODES.courseKinds)).toEqual({ unknown: 'что-то' });
        expect(mapCourseKind(' ', CODES.courseKinds)).toBeNull();
    });
});

describe('mapCourseFormat', () => {
    const long =
        'Самостоятельное изучение видеолекций, выполнение практических упражнений, тестирование после каждой темы. Возможно взаимодействие обучающихся.';
    const cases: [string, string[], boolean][] = [
        ['ДО: самостоятельное изучение', ['course_do_self'], false],
        ['ДО: Самостоятельное изучение', ['course_do_self'], false],
        [`Формат обучения ДО:\n${long}`, ['course_do_self'], true],
        [long, ['course_do_self'], true],
        [
            'Самостоятельное изучение видеолекций, выполнение практических упражнений, тестирование после каждой темы',
            ['course_do_self'],
            true,
        ],
        ['ДО', ['course_do'], false],
        ['онлайн', ['course_online'], false],
        ['Онлайн', ['course_online'], false],
        ['Онлайн-обучение', ['course_online'], false],
        ['Онлайн-обучение в записи', ['course_online_recorded'], false],
        [
            'Live-формат\nПрямые трансляции\nс сохранением на 30 дней после публикации урока',
            ['course_online_live'],
            true,
        ],
        ['Онлайн + 3 очных модуля', ['course_online_3_modules'], false],
        ['очно', ['course_offline'], false],
        ['Очно', ['course_offline'], false],
        ['Заочная', ['course_correspondence'], false],
        ['Неакадемический товар, онлайн', ['course_non_academic_online'], false],
        ['Семейная с прикреплением', ['course_family_attached'], false],
        ['Семейная без прикрепления', ['course_family_unattached'], false],
        [
            'Семейная с прикреплением/ Семейная без прикрепления/ Самообразование',
            ['course_family_attached', 'course_family_unattached', 'course_self_education'],
            false,
        ],
    ];

    it.each(cases)('%s', (raw, codes, hasNote) => {
        const result = mapCourseFormat(raw, CODES.studyFormats);
        expect(result).toMatchObject({ codes });
        expect(result !== null && 'note' in result && result.note !== undefined).toBe(hasNote);
        if (hasNote) expect(result).toMatchObject({ note: raw.trim() });
    });

    it('неизвестная форма и пусто', () => {
        expect(mapCourseFormat('Телепортация', CODES.studyFormats)).toEqual({
            unknown: 'Телепортация',
        });
        expect(mapCourseFormat('', CODES.studyFormats)).toBeNull();
    });
});

describe('isOfferFlagSet', () => {
    it('любой непустой флаг', () => {
        expect(isOfferFlagSet('Да')).toBe(true);
        expect(isOfferFlagSet('11 кл')).toBe(true);
        expect(isOfferFlagSet('')).toBe(false);
        expect(isOfferFlagSet(' - ')).toBe(false);
    });
});

describe('parseStateSupport', () => {
    it('+ -> true, пусто -> false', () => {
        expect(parseStateSupport('+')).toBe(true);
        expect(parseStateSupport(' + ')).toBe(true);
        expect(parseStateSupport('')).toBe(false);
    });
});

describe('справочники параметром', () => {
    it('уровень: код, которого нет в переданном списке, неизвестен; новый код известен', () => {
        expect(mapProgramLevel('БАК', ['СПО'])).toEqual({ unknown: 'БАК' });
        expect(mapProgramLevel('нов', ['СПО', 'НОВ'])).toEqual({ code: 'НОВ' });
    });

    it('вид курса: алиас МВА работает только если MBA есть в списке', () => {
        expect(mapCourseKind('МВА', ['ПК', 'MBA'])).toEqual({ code: 'MBA' });
        expect(mapCourseKind('МВА', ['ПК'])).toEqual({ unknown: 'МВА' });
        expect(mapCourseKind('курс', ['ПК'])).toEqual({ unknown: 'курс' });
    });

    it('форма курса: код правила отсутствует в справочнике -> неизвестная форма', () => {
        expect(mapCourseFormat('Онлайн', ['course_do'])).toEqual({ unknown: 'Онлайн' });
        expect(mapCourseFormat('Онлайн', ['course_online'])).toMatchObject({
            codes: ['course_online'],
        });
    });
});
