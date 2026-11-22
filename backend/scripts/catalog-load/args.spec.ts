import { describe, expect, it } from 'vitest';
import { parseCatalogLoadArgs } from './args';

describe('parseCatalogLoadArgs', () => {
    it('без флагов: всё выключено', () => {
        expect(parseCatalogLoadArgs([])).toEqual({ dryRun: false, replace: false, skipEmbeddings: false, embeddingsOnly: false });
    });

    it('разбирает четыре флага', () => {
        expect(parseCatalogLoadArgs(['--dry-run', '--replace', '--skip-embeddings'])).toEqual({
            dryRun: true,
            replace: true,
            skipEmbeddings: true,
            embeddingsOnly: false,
        });
        expect(parseCatalogLoadArgs(['--embeddings-only']).embeddingsOnly).toBe(true);
    });

    it('неизвестный флаг: ошибка со списком допустимых', () => {
        expect(() => parseCatalogLoadArgs(['--force'])).toThrow(/--force.*--dry-run, --replace, --skip-embeddings, --embeddings-only/);
    });

    it.each(['--dry-run', '--replace', '--skip-embeddings'])('--embeddings-only вместе с %s: ошибка о несовместимости', (flag) => {
        expect(() => parseCatalogLoadArgs(['--embeddings-only', flag])).toThrow(/несовместим/);
    });
});
