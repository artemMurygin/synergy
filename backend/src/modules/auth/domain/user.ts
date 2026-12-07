import type { Login } from './login';
import type { PasswordHash } from './password-hash';

export interface UserState {
    id: string;
    login: Login;
    passwordHash: PasswordHash;
    mustChangePassword: boolean;
    isActive: boolean;
    createdAt: Date;
    passwordChangedAt: Date;
    /** Ids of the explicitly assigned roles; the implicit `employee` role is not stored. */
    roleIds: readonly string[];
}

/** Persisted state; `roleIds` may be omitted for a user without roles. */
export type UserProps = Omit<UserState, 'roleIds'> & { roleIds?: readonly string[] };

export class User {
    private constructor(private props: UserState) {}

    static create(input: {
        id: string;
        login: Login;
        passwordHash: PasswordHash;
        mustChangePassword: boolean;
        isActive: boolean;
        createdAt: Date;
    }): User {
        return new User({
            id: input.id,
            login: input.login,
            passwordHash: input.passwordHash,
            mustChangePassword: input.mustChangePassword,
            isActive: input.isActive,
            createdAt: input.createdAt,
            passwordChangedAt: input.createdAt,
            roleIds: [],
        });
    }

    static createWithTemporaryPassword(input: {
        id: string;
        login: Login;
        passwordHash: PasswordHash;
        now: Date;
    }): User {
        return User.create({
            id: input.id,
            login: input.login,
            passwordHash: input.passwordHash,
            mustChangePassword: true,
            isActive: true,
            createdAt: input.now,
        });
    }

    static restore(props: UserProps): User {
        return new User({ ...props, roleIds: [...new Set(props.roleIds ?? [])] });
    }

    get id(): string {
        return this.props.id;
    }
    get login(): Login {
        return this.props.login;
    }
    get passwordHash(): PasswordHash {
        return this.props.passwordHash;
    }
    get mustChangePassword(): boolean {
        return this.props.mustChangePassword;
    }
    get isActive(): boolean {
        return this.props.isActive;
    }
    get createdAt(): Date {
        return this.props.createdAt;
    }
    get passwordChangedAt(): Date {
        return this.props.passwordChangedAt;
    }

    get roleIds(): readonly string[] {
        return this.props.roleIds;
    }

    canSignIn(): boolean {
        return this.props.isActive;
    }

    deactivate(): void {
        this.props.isActive = false;
    }

    /** Replaces the whole set of assigned roles; duplicates are dropped. */
    replaceRoleIds(roleIds: readonly string[]): void {
        this.props.roleIds = [...new Set(roleIds)];
    }

    activate(): void {
        this.props.isActive = true;
    }

    changePassword(hash: PasswordHash, now: Date): void {
        this.props.passwordHash = hash;
        this.props.mustChangePassword = false;
        this.props.passwordChangedAt = now;
    }

    /** Admin reset: a new temporary password, the employee must change it at the next sign-in. */
    resetToTemporaryPassword(hash: PasswordHash, now: Date): void {
        this.props.passwordHash = hash;
        this.props.mustChangePassword = true;
        this.props.passwordChangedAt = now;
    }
}
