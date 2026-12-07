import type { UserTransferSnapshot } from '../user-transfer-snapshot';

export abstract class UserTransferExportQuery {
    /** All departments and all users (including dismissed) with hashes and system roles. */
    abstract snapshot(): Promise<UserTransferSnapshot>;
}
