export type FontState = 'installed' | 'missing' | 'unknown';

/** Наличие фирменных шрифтов на сервере: `unknown`, когда проверить нечем (нет `fc-list`). */
export class FontAvailability {
    private constructor(
        readonly state: FontState,
        readonly missingFamilies: readonly string[],
    ) {}

    static installed(): FontAvailability {
        return new FontAvailability('installed', []);
    }

    static missing(families: readonly string[]): FontAvailability {
        return new FontAvailability('missing', [...families]);
    }

    static unknown(): FontAvailability {
        return new FontAvailability('unknown', []);
    }
}
