import { describe, expect, it } from 'vitest';
import { normalizeDirectionCode } from './direction-code';

describe('normalizeDirectionCode', () => {
    it('дата Google -> DD.MM.YY', () => {
        expect(normalizeDirectionCode('2002-03-09')).toEqual({ code: '09.03.02' });
    });

    it('NN.NN.NN как есть без предупреждения', () => {
        expect(normalizeDirectionCode('38.03.01')).toEqual({ code: '38.03.01' });
    });

    it('код научной специальности N.N.N как есть без предупреждения', () => {
        expect(normalizeDirectionCode('5.2.6')).toEqual({ code: '5.2.6' });
    });

    it('двойной код как есть с предупреждением', () => {
        expect(normalizeDirectionCode('13.03.02/ 38.03.01')).toEqual({
            code: '13.03.02/ 38.03.01',
            warning: 'direction_code',
        });
    });

    it('пусто -> null', () => {
        expect(normalizeDirectionCode('')).toEqual({ code: null });
        expect(normalizeDirectionCode(' - ')).toEqual({ code: null });
    });
});
