import { describe, expect, it } from 'vitest';
import type { VocalAiCallCardDto } from '../../domain/ports/vocal-ai-gateway.port';
import { toReferenceHints } from './call-summary-dto.mapper';

describe('toReferenceHints', () => {
    it('collects titles from the call data and skips blank ones', () => {
        const dto = {
            metricScores: [
                { metricId: '10747', metricTitle: 'Закрытие сделки' },
                { metricId: '10748', metricTitle: null },
            ],
            tags: [{ tagId: '5', tagValueId: '51', tagTitle: 'Тема', tagValueText: 'Цена' }],
            summaries: [{ summaryTypeId: '1544', summaryTitle: 'Саммари звонка' }],
        } as unknown as VocalAiCallCardDto;

        const hints = toReferenceHints(dto);

        expect(hints.metricTitles.get('10747')).toBe('Закрытие сделки');
        expect(hints.metricTitles.has('10748')).toBe(false);
        expect(hints.tagTitles.get('5')).toBe('Тема');
        expect(hints.tagValueTexts.get('51')).toBe('Цена');
        expect(hints.summaryTitles.get('1544')).toBe('Саммари звонка');
    });
});
