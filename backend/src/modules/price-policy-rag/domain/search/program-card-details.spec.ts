import { describe, expect, it } from 'vitest';
import {
    buildProgramCardDetails,
    type ProgramCardDetails,
    type RawProgramCardDetails,
} from './program-card-details';

const EMPTY: RawProgramCardDetails = {
    level: null,
    governmentSupport: null,
    direction: null,
    directionCode: null,
    specialization: null,
    profile: null,
    qualificationDiploma: null,
    notes: null,
    durations: null,
    admissionBases: null,
    offerNotes: null,
};
const build = (
    raw: Partial<RawProgramCardDetails>,
    notesMaxChars = 200,
): ProgramCardDetails | undefined =>
    buildProgramCardDetails({ ...EMPTY, ...raw }, { notesMaxChars });

describe('buildProgramCardDetails', () => {
    it('собирает snake_case объект и обрезает пробелы по краям', () => {
        expect(
            build({
                level: ' Бакалавриат ',
                governmentSupport: true,
                direction: ' Дизайн ',
                directionCode: '54.03.01',
                specialization: ' Графика ',
                profile: 'Профиль',
                qualificationDiploma: ' Дизайнер ',
                notes: ' заметка ',
                durations: [' 4 года ', '3 года'],
                admissionBases: ['11 классов'],
                offerNotes: [' примечание '],
            }),
        ).toEqual({
            level: 'Бакалавриат',
            government_support: true,
            direction: 'Дизайн',
            direction_code: '54.03.01',
            specialization: 'Графика',
            profile: 'Профиль',
            qualification_diploma: 'Дизайнер',
            notes: 'заметка',
            durations: ['4 года', '3 года'],
            admission_bases: ['11 классов'],
            offer_notes: ['примечание'],
        });
    });

    it('удаляет null, пустые и пробельные значения и пустые элементы списков', () => {
        expect(
            build({
                level: '   ',
                direction: 'Дизайн',
                specialization: '',
                durations: ['', '  ', '4 года'],
                admissionBases: ['  '],
                offerNotes: [],
            }),
        ).toEqual({ direction: 'Дизайн', durations: ['4 года'] });
    });

    it('government_support остаётся только при true', () => {
        expect(build({ governmentSupport: false, direction: 'Х' })).toEqual({ direction: 'Х' });
        expect(build({ governmentSupport: true })).toEqual({ government_support: true });
    });

    it('усекает notes и каждый offer_notes до notesMaxChars с «…»', () => {
        const long = 'а'.repeat(50);
        const details = build({ notes: long, offerNotes: [long, 'коротко'] }, 10);
        expect(details?.notes).toBe(`${'а'.repeat(9)}…`);
        expect(details?.offer_notes).toEqual([`${'а'.repeat(9)}…`, 'коротко']);
        expect(build({ notes: 'а'.repeat(10) }, 10)?.notes).toBe('а'.repeat(10));
    });

    it('возвращает undefined, если ничего не осталось', () => {
        expect(build({})).toBeUndefined();
        expect(build({ governmentSupport: false, level: ' ', durations: [' '] })).toBeUndefined();
    });
});
