import { ArgumentInvalidError } from '../../../shared/errors';
import type { BlockKey, BlockKind } from './block-key';
import type { CardKey } from './card-key';

export const SHOT_SIDES = ['old', 'new'] as const;
export type ShotSide = (typeof SHOT_SIDES)[number];

export const SHOT_UNAVAILABLE_REASONS = [
    'no_old_html',
    'no_new_html',
    'block_mismatch',
    'block_not_found',
    'render_error',
    'not_uploaded',
    'expired',
] as const;
export type ShotUnavailableReason = (typeof SHOT_UNAVAILABLE_REASONS)[number];

export class InvalidShotSideError extends ArgumentInvalidError {}

export const ShotSide = {
    parse(raw: string): ShotSide {
        const side = SHOT_SIDES.find((candidate) => candidate === raw);
        if (side === undefined) throw new InvalidShotSideError(`Unknown shot side: ${raw}`);
        return side;
    },
    /** У добавленного блока нет «было», у удалённого нет «стало». */
    isAllowedFor(side: ShotSide, kind: BlockKind): boolean {
        if (kind === 'added') return side === 'new';
        if (kind === 'removed') return side === 'old';
        return true;
    },
};

export const ShotUnavailableReason = {
    parse(raw: string): ShotUnavailableReason {
        const reason = SHOT_UNAVAILABLE_REASONS.find((candidate) => candidate === raw);
        if (reason === undefined) {
            throw new InvalidShotSideError(`Unknown shot unavailable reason: ${raw}`);
        }
        return reason;
    },
};

export interface BlockShotProps {
    cardKey: CardKey;
    blockKey: BlockKey;
    side: ShotSide;
    expected: boolean;
    objectKey: string | null;
    sizeBytes: number | null;
    unavailable: ShotUnavailableReason | null;
}

/** Снимок блока: ожидается, загружен или недоступен. */
export class BlockShot {
    private constructor(private props: BlockShotProps) {}

    /** `unavailable = null` — снимок ожидается от монитора. */
    static create(input: {
        cardKey: CardKey;
        blockKey: BlockKey;
        side: ShotSide;
        unavailable: ShotUnavailableReason | null;
    }): BlockShot {
        if (!ShotSide.isAllowedFor(input.side, input.blockKey.kind)) {
            throw new InvalidShotSideError(
                `Side ${input.side} is not allowed for ${input.blockKey.kind} block`,
            );
        }
        return new BlockShot({
            ...input,
            expected: input.unavailable === null,
            objectKey: null,
            sizeBytes: null,
        });
    }

    static restore(props: BlockShotProps): BlockShot {
        return new BlockShot({ ...props });
    }

    get cardKey(): CardKey {
        return this.props.cardKey;
    }
    get blockKey(): BlockKey {
        return this.props.blockKey;
    }
    get side(): ShotSide {
        return this.props.side;
    }
    get expected(): boolean {
        return this.props.expected;
    }
    get objectKey(): string | null {
        return this.props.objectKey;
    }
    get sizeBytes(): number | null {
        return this.props.sizeBytes;
    }
    get unavailable(): ShotUnavailableReason | null {
        return this.props.unavailable;
    }

    matches(cardKey: CardKey, blockKey: BlockKey, side: ShotSide): boolean {
        return (
            this.props.cardKey.equals(cardKey) &&
            this.props.blockKey.equals(blockKey) &&
            this.props.side === side
        );
    }

    /** Ожидаемый снимок, который ещё не загружен и не помечен недоступным. */
    get isMissing(): boolean {
        return this.props.expected && this.props.objectKey === null;
    }

    upload(objectKey: string, sizeBytes: number): void {
        this.props.objectKey = objectKey;
        this.props.sizeBytes = sizeBytes;
        this.props.unavailable = null;
    }

    markNotUploaded(): void {
        this.props.unavailable = 'not_uploaded';
    }

    /** Срок хранения истёк: загруженный PNG удалён из хранилища, остальные причины не меняются. */
    expire(): void {
        if (this.props.objectKey === null) return;
        this.props.objectKey = null;
        this.props.sizeBytes = null;
        this.props.unavailable = 'expired';
    }
}
