import { describe, expect, expectTypeOf, it } from 'vitest';
import { defineModuleConfig } from './define-module-config';

describe('defineModuleConfig', () => {
    const config = defineModuleConfig({
        base: { retries: 3, name: 'x' },
        development: { mode: 'off', level: 'debug' },
        production: { mode: 'webhook', level: 'info' },
    });

    it('base возвращает общие значения', () => {
        expect(config.base).toEqual({ retries: 3, name: 'x' });
    });

    it('forProfile объединяет base и значения профиля', () => {
        expect(config.forProfile('development')).toEqual({
            retries: 3,
            name: 'x',
            mode: 'off',
            level: 'debug',
        });
        expect(config.forProfile('production')).toEqual({
            retries: 3,
            name: 'x',
            mode: 'webhook',
            level: 'info',
        });
    });

    it('результат заморожен', () => {
        expect(Object.isFrozen(config)).toBe(true);
        expect(Object.isFrozen(config.base)).toBe(true);
        expect(Object.isFrozen(config.forProfile('production'))).toBe(true);
    });

    it('литералы не расширяются до string', () => {
        expectTypeOf(config.base.retries).toEqualTypeOf<3>();
        expectTypeOf(config.forProfile('production').mode).toEqualTypeOf<'off' | 'webhook'>();
    });

    it('ключ только в одном профиле — ошибка типов', () => {
        defineModuleConfig({
            base: {},
            development: { a: 1 },
            // @ts-expect-error ключ `a` отсутствует в production
            production: {},
        });
        defineModuleConfig({
            base: {},
            // @ts-expect-error ключ `b` отсутствует в development
            development: {},
            production: { b: 1 },
        });
    });

    it('ключ одновременно в base и профиле — ошибка типов', () => {
        defineModuleConfig({
            base: { a: 1 },
            // @ts-expect-error ключ `a` уже есть в base
            development: { a: 2 },
            // @ts-expect-error ключ `a` уже есть в base
            production: { a: 3 },
        });
    });
});
