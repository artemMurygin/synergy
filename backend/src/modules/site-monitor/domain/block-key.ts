import { ArgumentInvalidError } from '../../../shared/errors';

export const BLOCK_KINDS = ['changed', 'added', 'removed'] as const;

export type BlockKind = (typeof BLOCK_KINDS)[number];

export class InvalidBlockKeyError extends ArgumentInvalidError {}

const FORMAT = /^(changed|added|removed):(0|[1-9]\d{0,5})$/;

/** Ключ блока `changed:0`, `added:1`, `removed:2`: безопасен для ключа S3. */
export class BlockKey {
    private constructor(
        readonly kind: BlockKind,
        readonly index: number,
    ) {}

    static parse(raw: string): BlockKey {
        const match = FORMAT.exec(raw);
        if (match === null) {
            throw new InvalidBlockKeyError(`Block key must look like changed:0, got ${raw}`);
        }
        return new BlockKey(match[1] as BlockKind, Number(match[2]));
    }

    static create(kind: BlockKind, index: number): BlockKey {
        return BlockKey.parse(`${kind}:${String(index)}`);
    }

    get value(): string {
        return `${this.kind}:${String(this.index)}`;
    }

    equals(other: BlockKey): boolean {
        return this.value === other.value;
    }
}
