import { describe, expect, it } from 'vitest';
import { LOGGER_CONFIG } from './logger.config';

describe('LOGGER_CONFIG', () => {
    it('development даёт уровень debug', () => {
        expect(LOGGER_CONFIG.forProfile('development').level).toBe('debug');
    });

    it('production даёт уровень info', () => {
        expect(LOGGER_CONFIG.forProfile('production').level).toBe('info');
    });

    it('метка Loki audit-agent в обоих профилях', () => {
        expect(LOGGER_CONFIG.forProfile('development').lokiLabelsApp).toBe('audit-agent');
        expect(LOGGER_CONFIG.forProfile('production').lokiLabelsApp).toBe('audit-agent');
    });
});
