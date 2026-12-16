import { describe, expect, it, vi } from 'vitest';
import type { PinoLogger } from 'nestjs-pino';
import { FontAvailability } from '../../domain/brand/font-availability';
import { BrandCatalogInvalidError } from '../../domain/errors';
import type { BrandCatalogReaderPort } from '../../domain/ports/brand-catalog-reader.port';
import { BrandStartupCheck } from '../../interface/startup/brand-startup-check';

const CATALOG = { fonts: { display: 'Onest', body: 'Raleway' } };

function setup(availability: FontAvailability): {
    check: BrandStartupCheck;
    read: ReturnType<typeof vi.fn>;
    fonts: ReturnType<typeof vi.fn>;
    warn: ReturnType<typeof vi.fn>;
} {
    const read = vi.fn().mockResolvedValue(CATALOG);
    const fonts = vi.fn().mockResolvedValue(availability);
    const warn = vi.fn();
    const check = new BrandStartupCheck({ read }, { check: fonts }, {
        warn,
    } as unknown as PinoLogger);
    return { check, read, fonts, warn };
}

describe('BrandStartupCheck', () => {
    it('passes when the catalog reads and fonts are installed', async () => {
        const s = setup(FontAvailability.installed());

        await expect(s.check.onModuleInit()).resolves.toBeUndefined();
        expect(s.read).toHaveBeenCalledOnce();
        expect(s.fonts).toHaveBeenCalledWith(['Onest', 'Raleway']);
        expect(s.warn).not.toHaveBeenCalled();
    });

    it('fails startup with the file name from the reader', async () => {
        const reader = {
            read: vi
                .fn()
                .mockRejectedValue(new BrandCatalogInvalidError('нет файла Onest-Bold.ttf')),
        } as unknown as BrandCatalogReaderPort;
        const check = new BrandStartupCheck(reader, { check: vi.fn() }, {
            warn: vi.fn(),
        } as unknown as PinoLogger);

        await expect(check.onModuleInit()).rejects.toThrow(/Onest-Bold\.ttf/);
    });

    it('missing fonts: warning in the log, startup continues', async () => {
        const s = setup(FontAvailability.missing(['Raleway']));

        await expect(s.check.onModuleInit()).resolves.toBeUndefined();
        expect(s.warn).toHaveBeenCalledOnce();
        expect(JSON.stringify(s.warn.mock.calls[0])).toContain('Raleway');
    });

    it('unknown fonts state: warning, startup continues', async () => {
        const s = setup(FontAvailability.unknown());

        await expect(s.check.onModuleInit()).resolves.toBeUndefined();
        expect(s.warn).toHaveBeenCalledOnce();
    });

    it('font check failure does not break startup', async () => {
        const s = setup(FontAvailability.installed());
        s.fonts.mockRejectedValue(new Error('boom'));

        await expect(s.check.onModuleInit()).resolves.toBeUndefined();
        expect(s.warn).toHaveBeenCalledOnce();
    });
});
