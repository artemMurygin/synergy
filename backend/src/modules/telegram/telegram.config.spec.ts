import { describe, expect, it } from 'vitest';
import { DEFAULT_HANDLER_TIMEOUT_MS } from '../../shared/outbox/infrastructure/outbox-settings';
import { TELEGRAM_CONFIG } from './telegram.config';

describe('TELEGRAM_CONFIG', () => {
    it('keeps the current defaults in base', () => {
        expect(TELEGRAM_CONFIG.base).toEqual({
            botUsername: 'Synergy_kd_assistant_bot',
            linkTokenTtlSeconds: 600,
            deliveryReservationMs: 120_000,
        });
    });

    it('differs between profiles only in updatesMode', () => {
        expect(TELEGRAM_CONFIG.forProfile('development').updatesMode).toBe('off');
        expect(TELEGRAM_CONFIG.forProfile('production').updatesMode).toBe('webhook');
    });

    it.each(['development', 'production'] as const)(
        'delivery reservation outlives the outbox handler timeout in %s',
        (profile) => {
            expect(TELEGRAM_CONFIG.forProfile(profile).deliveryReservationMs).toBeGreaterThan(
                DEFAULT_HANDLER_TIMEOUT_MS,
            );
        },
    );
});
