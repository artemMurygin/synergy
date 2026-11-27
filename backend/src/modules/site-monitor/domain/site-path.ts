import { ArgumentInvalidError } from '../../../shared/errors';

export class InvalidSitePathError extends ArgumentInvalidError {}

/** Путь страницы сайта (pathname без query и завершающего слеша). */
export class SitePath {
    private constructor(readonly value: string) {}

    /** Принимает полный URL или путь, начинающийся с `/`. */
    static from(raw: string): SitePath {
        let pathname: string;
        if (raw.startsWith('/')) {
            pathname = raw.split(/[?#]/, 1)[0];
        } else {
            try {
                pathname = new URL(raw).pathname;
            } catch {
                throw new InvalidSitePathError(`Not a site url or path: ${raw}`);
            }
        }
        const trimmed = pathname.replace(/\/+$/, '');
        return new SitePath(trimmed === '' ? '/' : trimmed);
    }

    /** Совпадает с разделом или лежит внутри него по границе сегмента. */
    isWithin(section: SitePath): boolean {
        if (section.value === '/') return true;
        return this.value === section.value || this.value.startsWith(`${section.value}/`);
    }

    /** Раздел — первые два сегмента. */
    section(): SitePath {
        const segments = this.value.split('/').filter((segment) => segment !== '');
        if (segments.length === 0) return new SitePath('/');
        return new SitePath(`/${segments.slice(0, 2).join('/')}`);
    }

    equals(other: SitePath): boolean {
        return this.value === other.value;
    }
}
