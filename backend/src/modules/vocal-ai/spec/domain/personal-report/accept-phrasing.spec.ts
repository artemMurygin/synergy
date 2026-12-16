import { describe, expect, it } from 'vitest';
import { acceptPhrasing } from '../../../domain/personal-report/accept-phrasing';

const input = {
    items: [
        { criterionId: 'a', title: 'А', count: 2, totalCalls: 5, reasons: [] },
        { criterionId: 'b', title: 'Б', count: 1, totalCalls: 5, reasons: [] },
    ],
};

describe('acceptPhrasing', () => {
    it('принимает формулировки для критериев из входа', () => {
        const res = acceptPhrasing(input, { items: [{ criterionId: 'a', text: ' Текст А ' }] }, 50);
        expect(res.texts.get('a')).toBe('Текст А');
        expect(res.rejected).toEqual([]);
    });

    it('дубликат: первый принят, остальные в rejected', () => {
        const res = acceptPhrasing(
            input,
            {
                items: [
                    { criterionId: 'a', text: 'первый' },
                    { criterionId: 'a', text: 'второй' },
                ],
            },
            50,
        );
        expect(res.texts.get('a')).toBe('первый');
        expect(res.rejected).toEqual([{ criterionId: 'a', text: 'второй' }]);
    });

    it('неизвестный критерий, пустой и слишком длинный текст отклоняются', () => {
        const res = acceptPhrasing(
            input,
            {
                items: [
                    { criterionId: 'zzz', text: 'чужой' },
                    { criterionId: 'a', text: '   ' },
                    { criterionId: 'b', text: 'x'.repeat(11) },
                ],
            },
            10,
        );
        expect(res.texts.size).toBe(0);
        expect(res.rejected).toHaveLength(3);
    });

    it('пустой после отклонения критерий может быть принят следующим элементом', () => {
        const res = acceptPhrasing(
            input,
            {
                items: [
                    { criterionId: 'a', text: '' },
                    { criterionId: 'a', text: 'нормально' },
                ],
            },
            50,
        );
        expect(res.texts.get('a')).toBe('нормально');
        expect(res.rejected).toHaveLength(1);
    });
});
