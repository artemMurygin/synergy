export type ConfigProfile = 'development' | 'production';

/** Ключ не может быть одновременно в `base` и в профиле. */
export type NoOverlap<B, P> = { [K in keyof P]: K extends keyof B ? never : P[K] };

/** Ключи, заданные в другом профиле, но не в этом, — ошибка типов. */
type Missing<Own, Other> = { [K in Exclude<keyof Other, keyof Own>]: never };

export interface ModuleConfig<T extends object, B extends object = T> {
    readonly base: Readonly<B>;
    forProfile(profile: ConfigProfile): Readonly<T>;
}

/**
 * Конфиг модуля: общие значения `base` и значения профилей `development`/`production`.
 * Набор ключей профилей должен совпадать и не пересекаться с `base`.
 */
export function defineModuleConfig<
    const B extends object,
    const D extends object,
    const P extends object,
>(spec: {
    base: B;
    development: D & NoOverlap<B, D> & Missing<D, P>;
    production: P & NoOverlap<B, P> & Missing<P, D>;
}): ModuleConfig<B & (D | P), B> {
    const base = Object.freeze({ ...spec.base }) as Readonly<B>;
    const profiles: Record<ConfigProfile, Readonly<B & (D | P)>> = {
        development: Object.freeze({ ...spec.base, ...spec.development }) as Readonly<B & (D | P)>,
        production: Object.freeze({ ...spec.base, ...spec.production }) as Readonly<B & (D | P)>,
    };
    return Object.freeze({
        base,
        forProfile: (profile: ConfigProfile) => profiles[profile],
    });
}
