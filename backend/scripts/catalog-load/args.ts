export interface CatalogLoadArgs {
    readonly dryRun: boolean;
    readonly replace: boolean;
    readonly skipEmbeddings: boolean;
    readonly embeddingsOnly: boolean;
    readonly overwriteEdits: boolean;
}

export const CATALOG_LOAD_FLAGS = ['--dry-run', '--replace', '--skip-embeddings', '--embeddings-only', '--overwrite-edits'] as const;

export class CatalogLoadArgsError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'CatalogLoadArgsError';
    }
}

/** Разбор флагов CLI (D12): неизвестный флаг и несовместимые сочетания — CatalogLoadArgsError. */
export function parseCatalogLoadArgs(argv: readonly string[]): CatalogLoadArgs {
    const known = new Set<string>(CATALOG_LOAD_FLAGS);
    for (const arg of argv) {
        if (!known.has(arg)) {
            throw new CatalogLoadArgsError(`Неизвестный флаг ${arg}. Допустимые: ${CATALOG_LOAD_FLAGS.join(', ')}`);
        }
    }
    const has = (flag: string): boolean => argv.includes(flag);
    const args: CatalogLoadArgs = {
        dryRun: has('--dry-run'),
        replace: has('--replace'),
        skipEmbeddings: has('--skip-embeddings'),
        embeddingsOnly: has('--embeddings-only'),
        overwriteEdits: has('--overwrite-edits'),
    };
    if (args.overwriteEdits && !args.replace) {
        throw new CatalogLoadArgsError('--overwrite-edits допустим только вместе с --replace');
    }
    if (args.embeddingsOnly && (args.dryRun || args.replace || args.skipEmbeddings)) {
        throw new CatalogLoadArgsError(
            '--embeddings-only несовместим с --dry-run, --replace и --skip-embeddings',
        );
    }
    return args;
}
