import { describe, expect, it, vi } from 'vitest';
import type { FcListRunner } from '../../../infrastructure/brand/fc-list-installed-fonts';
import { FcListInstalledFonts } from '../../../infrastructure/brand/fc-list-installed-fonts';

function runner(output: string): FcListRunner {
    return vi.fn<FcListRunner>().mockResolvedValue({ exitCode: 0, output });
}

describe('FcListInstalledFonts', () => {
    it('installed, когда все семейства есть в выводе fc-list', async () => {
        const run = vi.fn<FcListRunner>().mockResolvedValue({
            exitCode: 0,
            output: 'Onest\nOnest SemiBold,Onest\nRaleway\nDejaVu Sans\n',
        });
        const result = await new FcListInstalledFonts(run).check(['Onest', 'Raleway']);

        expect(result).toMatchObject({ state: 'installed', missingFamilies: [] });
        expect(run).toHaveBeenCalledWith('fc-list', [':', 'family']);
    });

    it('missing со списком недостающих семейств', async () => {
        const run = runner('Onest\nDejaVu Sans\n');
        const result = await new FcListInstalledFonts(run).check(['Onest', 'Raleway']);

        expect(result).toMatchObject({ state: 'missing', missingFamilies: ['Raleway'] });
    });

    it('не путает семейство с префиксом имени', async () => {
        const result = await new FcListInstalledFonts(runner('Onest Mono\n')).check(['Onest']);

        expect(result.state).toBe('missing');
    });

    it('unknown, когда команды fc-list нет', async () => {
        const run = vi
            .fn()
            .mockRejectedValue(Object.assign(new Error('spawn'), { code: 'ENOENT' }));
        const result = await new FcListInstalledFonts(run).check(['Onest']);

        expect(result).toMatchObject({ state: 'unknown', missingFamilies: [] });
    });

    it('unknown, когда fc-list завершился с ошибкой', async () => {
        const run = vi.fn<FcListRunner>().mockResolvedValue({ exitCode: 1, output: '' });

        expect((await new FcListInstalledFonts(run).check(['Onest'])).state).toBe('unknown');
    });
});
