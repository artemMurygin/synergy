import { describe, expect, it, vi } from 'vitest';
import { BrandCatalogInvalidError } from '../../domain/errors';
import type { BrandCatalogReaderPort } from '../../domain/ports/brand-catalog-reader.port';
import { BrandStartupCheck } from '../../interface/startup/brand-startup-check';

describe('BrandStartupCheck', () => {
    it('passes when the catalog reads', async () => {
        const read = vi.fn().mockResolvedValue({});
        const check = new BrandStartupCheck({ read });

        await expect(check.onModuleInit()).resolves.toBeUndefined();
        expect(read).toHaveBeenCalledOnce();
    });

    it('fails startup with the file name from the reader', async () => {
        const reader = {
            read: vi
                .fn()
                .mockRejectedValue(new BrandCatalogInvalidError('нет файла Onest-Bold.ttf')),
        } as unknown as BrandCatalogReaderPort;

        await expect(new BrandStartupCheck(reader).onModuleInit()).rejects.toThrow(
            /Onest-Bold\.ttf/,
        );
    });
});
