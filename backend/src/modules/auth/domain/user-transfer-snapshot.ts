/** Snapshot of the org structure and users for transfer between environments. */
export interface TransferredDepartment {
    id: string;
    name: string;
    parent?: string;
    /** Present only when the head is an active user. */
    head?: string;
}

export type TransferredSystemRole = 'admin' | 'developer';

export interface TransferredUser {
    id: string;
    login: string;
    /** argon2id hash as stored. */
    passwordHash: string;
    mustChangePassword: boolean;
    isActive: boolean;
    lastName?: string;
    firstName?: string;
    middleName?: string;
    departmentId?: string;
    position?: string;
    email?: string;
    scrmEmployeeId?: string;
    roles: TransferredSystemRole[];
}

export interface UserTransferSnapshot {
    departments: TransferredDepartment[];
    users: TransferredUser[];
}
