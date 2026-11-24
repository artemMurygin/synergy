import { describe, expect, it } from 'vitest';
import { RawGradingSchema } from './raw-grading';

const j = { passed: true, comment: 'ok' };
const valid = (): Record<string, unknown> => ({
    independence: j,
    k1: j,
    k2: j,
    k3: j,
    k4: j,
    k5Errors: [
        { fragment: 'вместо того, чтобы', correction: 'вместо того чтобы', type: 'пунктуация' },
    ],
    summary: 'Итог.',
    recommendations: ['Совет'],
});

describe('RawGradingSchema', () => {
    it('принимает полный ответ', () => {
        expect(RawGradingSchema.safeParse(valid()).success).toBe(true);
    });

    it('принимает пустой список ошибок К5', () => {
        expect(RawGradingSchema.safeParse({ ...valid(), k5Errors: [] }).success).toBe(true);
    });

    it('отклоняет ответ без k3', () => {
        const { k3: _k3, ...rest } = valid();
        expect(RawGradingSchema.safeParse(rest).success).toBe(false);
    });

    it('отклоняет ответ без independence', () => {
        const { independence: _i, ...rest } = valid();
        expect(RawGradingSchema.safeParse(rest).success).toBe(false);
    });

    it('отклоняет суждение без passed', () => {
        expect(RawGradingSchema.safeParse({ ...valid(), k1: { comment: 'x' } }).success).toBe(
            false,
        );
    });

    it('отклоняет неизвестный тип ошибки', () => {
        const bad = { ...valid(), k5Errors: [{ fragment: 'а', correction: 'б', type: 'стиль' }] };
        expect(RawGradingSchema.safeParse(bad).success).toBe(false);
    });

    it('рекомендации: 0 и 6 отклоняются, 1–5 принимаются', () => {
        expect(RawGradingSchema.safeParse({ ...valid(), recommendations: [] }).success).toBe(false);
        expect(
            RawGradingSchema.safeParse({
                ...valid(),
                recommendations: ['1', '2', '3', '4', '5', '6'],
            }).success,
        ).toBe(false);
        expect(
            RawGradingSchema.safeParse({ ...valid(), recommendations: ['1', '2', '3', '4', '5'] })
                .success,
        ).toBe(true);
    });
});
