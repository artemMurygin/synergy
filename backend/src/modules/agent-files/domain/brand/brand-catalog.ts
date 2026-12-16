export interface TextStyle {
    readonly font: 'display' | 'body';
    readonly sizePt: number;
    readonly weight: number;
    readonly lineHeight?: number;
}

export interface TilePaletteEntry {
    readonly bg: string;
    readonly fg: string;
}

export interface BrandCatalogData {
    readonly version: string;
    readonly colors: Readonly<Record<string, string>>;
    readonly chartSeries: readonly string[];
    readonly chartHighlight: string;
    readonly fonts: {
        readonly display: string;
        readonly body: string;
        readonly files: Readonly<Record<string, readonly string[]>>;
    };
    readonly typeScale: {
        readonly slide: Readonly<Record<string, TextStyle>>;
        readonly document: Readonly<Record<string, TextStyle>>;
        readonly spreadsheet: Readonly<Record<string, TextStyle>>;
        readonly displayMinPt: number;
    };
    readonly layout: {
        readonly slide: {
            readonly widthIn: number;
            readonly heightIn: number;
            readonly marginIn: number;
        };
        readonly a4: {
            readonly widthMm: number;
            readonly heightMm: number;
            readonly marginMm: number;
        };
        readonly gridStepPt: number;
        readonly radiusPx: Readonly<Record<string, number>>;
    };
    /** Пути ресурсов абсолютные; остальные значения (например `logoAspect`) как в `brand.json`. */
    readonly assets: Readonly<Record<string, string | number>>;
    readonly masters: { readonly slide: readonly string[]; readonly a4: readonly string[] };
    readonly tilePalette: readonly TilePaletteEntry[];
}

/** Каталог бренда: содержимое `brand.json` с абсолютными путями ресурсов. */
export class BrandCatalog {
    private constructor(private readonly data: BrandCatalogData) {
        Object.freeze(this);
    }

    /** Принимает уже проверенные данные: схема и абсолютные пути на стороне адаптера. */
    static of(data: BrandCatalogData): BrandCatalog {
        return new BrandCatalog(data);
    }

    get version(): string {
        return this.data.version;
    }
    get colors(): BrandCatalogData['colors'] {
        return this.data.colors;
    }
    get chartSeries(): BrandCatalogData['chartSeries'] {
        return this.data.chartSeries;
    }
    get chartHighlight(): string {
        return this.data.chartHighlight;
    }
    get fonts(): BrandCatalogData['fonts'] {
        return this.data.fonts;
    }
    get typeScale(): BrandCatalogData['typeScale'] {
        return this.data.typeScale;
    }
    get layout(): BrandCatalogData['layout'] {
        return this.data.layout;
    }
    get assets(): BrandCatalogData['assets'] {
        return this.data.assets;
    }
    get masters(): BrandCatalogData['masters'] {
        return this.data.masters;
    }
    get tilePalette(): BrandCatalogData['tilePalette'] {
        return this.data.tilePalette;
    }
}
