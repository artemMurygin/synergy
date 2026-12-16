import type { FontAvailability } from '../brand/font-availability';

/** Проверка, что семейства шрифтов установлены в системе, где рендерится документ. */
export abstract class InstalledFontsPort {
    abstract check(families: readonly string[]): Promise<FontAvailability>;
}
