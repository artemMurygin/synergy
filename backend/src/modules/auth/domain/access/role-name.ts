export const MAX_ROLE_NAME_LENGTH = 100;

export class InvalidRoleNameError extends Error {}

/** Role name: trimmed, 1-100 characters; compared by trim + lower case key. */
export class RoleName {
    private constructor(readonly value: string) {}

    static of(raw: string): RoleName {
        const value = raw.trim();
        if (value.length === 0) {
            throw new InvalidRoleNameError('Role name must not be empty');
        }
        if (value.length > MAX_ROLE_NAME_LENGTH) {
            throw new InvalidRoleNameError(
                `Role name is longer than ${String(MAX_ROLE_NAME_LENGTH)} characters`,
            );
        }
        return new RoleName(value);
    }

    get key(): string {
        return this.value.toLowerCase();
    }

    equals(other: RoleName): boolean {
        return this.key === other.key;
    }
}
