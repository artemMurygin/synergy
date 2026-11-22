import { InvalidRetentionError } from './errors';

export { InvalidRetentionError } from './errors';

export interface RetentionProps {
    heldUntil: Date | null;
    expiresAt: Date | null;
    pinnedAt?: Date | null;
}

/**
 * Срок хранения: удержание до `heldUntil`, удаление в `expiresAt` или бессрочное закрепление
 * (`pinnedAt`, оба срока пусты).
 */
export class Retention {
    readonly heldUntil: Date | null;

    readonly expiresAt: Date | null;

    readonly pinnedAt: Date | null;

    private constructor({ heldUntil, expiresAt, pinnedAt = null }: RetentionProps) {
        if (pinnedAt !== null) {
            if (heldUntil !== null || expiresAt !== null) {
                throw new InvalidRetentionError('A pinned retention must have no terms');
            }
        } else if ((heldUntil === null) === (expiresAt === null)) {
            throw new InvalidRetentionError('Exactly one of heldUntil and expiresAt must be set');
        }
        assertValidDate(heldUntil);
        assertValidDate(expiresAt);
        assertValidDate(pinnedAt);
        this.pinnedAt = pinnedAt === null ? null : new Date(pinnedAt.getTime());
        this.heldUntil = heldUntil === null ? null : new Date(heldUntil.getTime());
        this.expiresAt = expiresAt === null ? null : new Date(expiresAt.getTime());
        Object.freeze(this);
    }

    static of(props: RetentionProps): Retention {
        return new Retention(props);
    }

    static heldUntil(until: Date): Retention {
        return new Retention({ heldUntil: until, expiresAt: null });
    }

    static expiring(at: Date): Retention {
        return new Retention({ heldUntil: null, expiresAt: at });
    }

    static pinned(at: Date): Retention {
        return new Retention({ heldUntil: null, expiresAt: null, pinnedAt: at });
    }

    get isPinned(): boolean {
        return this.pinnedAt !== null;
    }

    isHeld(): boolean {
        return this.heldUntil !== null;
    }

    equals(other: Retention): boolean {
        return (
            this.heldUntil?.getTime() === other.heldUntil?.getTime() &&
            this.expiresAt?.getTime() === other.expiresAt?.getTime() &&
            this.pinnedAt?.getTime() === other.pinnedAt?.getTime()
        );
    }
}

function assertValidDate(value: Date | null): void {
    if (value !== null && Number.isNaN(value.getTime())) {
        throw new InvalidRetentionError('Retention date is invalid');
    }
}
