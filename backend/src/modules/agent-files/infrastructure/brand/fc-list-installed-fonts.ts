import { FontAvailability } from '../../domain/brand/font-availability';
import { InstalledFontsPort } from '../../domain/ports/installed-fonts.port';
import { runProcess } from '../scripts/run-process';

export type FcListRunner = (
    command: string,
    args: readonly string[],
) => Promise<{ exitCode: number | null; output: string }>;

const defaultRunner: FcListRunner = (command, args) =>
    runProcess(command, args, {
        timeoutMs: 10_000,
        outputMaxChars: 200_000,
        env: { PATH: process.env.PATH ?? '' },
    });

/** Проверка шрифтов через `fc-list : family`; нет команды (macOS без fontconfig) — `unknown`. */
export class FcListInstalledFonts extends InstalledFontsPort {
    constructor(private readonly run: FcListRunner = defaultRunner) {
        super();
    }

    async check(families: readonly string[]): Promise<FontAvailability> {
        let output: string;
        try {
            const result = await this.run('fc-list', [':', 'family']);
            if (result.exitCode !== 0) return FontAvailability.unknown();
            output = result.output;
        } catch {
            return FontAvailability.unknown();
        }
        // Строка fc-list: «Onest SemiBold,Onest» — несколько имён семейства через запятую.
        const installed = new Set(
            output
                .split('\n')
                .flatMap((line) => line.split(','))
                .map((name) => name.trim())
                .filter((name) => name !== ''),
        );
        const missing = families.filter((family) => !installed.has(family));
        return missing.length === 0
            ? FontAvailability.installed()
            : FontAvailability.missing(missing);
    }
}
