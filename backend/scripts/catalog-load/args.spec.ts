import { describe, expect, it } from 'vitest';
import { parseCatalogLoadArgs } from './args';

describe('parseCatalogLoadArgs', () => {
    it('без флагов: всё выключено', () => {
        expect(parseCatalogLoadArgs([])).toEqual({
            dryRun: false,
            replace: false,
            skipEmbeddings: false,
            embeddingsOnly: false,
            overwriteEdits: false,
        });
    });

    it('разбирает четыре флага', () => {
        expect(parseCatalogLoadArgs(['--dry-run', '--replace', '--skip-embeddings'])).toEqual({
            dryRun: true,
            replace: true,
            skipEmbeddings: true,
            embeddingsOnly: false,
            overwriteEdits: false,
        });
        expect(parseCatalogLoadArgs(['--embeddings-only']).embeddingsOnly).toBe(true);
    });

    it('неизвестный флаг: ошибка со списком допустимых', () => {
        expect(() => parseCatalogLoadArgs(['--force'])).toThrow(/--force.*--dry-run, --replace, --skip-embeddings, --embeddings-only, --overwrite-edits/);
    });

    it.each(['--dry-run', '--replace', '--skip-embeddings'])('--embeddings-only вместе с %s: ошибка о несовместимости', (flag) => {
        expect(() => parseCatalogLoadArgs(['--embeddings-only', flag])).toThrow(/несовместим/);
    });

    it('--overwrite-edits вместе с --replace: разрешён', () => {
        expect(parseCatalogLoadArgs(['--replace', '--overwrite-edits']).overwriteEdits).toBe(true);
    });

    it.each([[[]], [['--dry-run']], [['--skip-embeddings']], [['--embeddings-only']]])(
        '--overwrite-edits без --replace (%j): ошибка несовместимых флагов',
        (rest) => {
            expect(() => parseCatalogLoadArgs([...rest, '--overwrite-edits'])).toThrow(/--overwrite-edits.*--replace/);
        },
    );
});
