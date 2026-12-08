import { describe, expect, it } from 'vitest';
import { QualityScore } from '../../../domain/quality-report/quality-score';

describe('QualityScore', () => {
    it('округляет half-up до десятых и хранит целые десятые', () => {
        expect(QualityScore.fromPercent(76.25).tenths).toBe(763);
        expect(QualityScore.fromPercent(68.44).tenths).toBe(684);
        expect(QualityScore.fromPercent(70).tenths).toBe(700);
    });

    it('minus возвращает разность в десятых', () => {
        const a = QualityScore.fromPercent(76.25);
        const b = QualityScore.fromPercent(68.44);
        expect(a.minus(b)).toBe(79);
        expect(b.minus(a)).toBe(-79);
    });
});
