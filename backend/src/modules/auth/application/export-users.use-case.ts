import { Injectable } from '@nestjs/common';
import { UserTransferExportQuery } from '../domain/ports/user-transfer-export-query.port';
import type { UserTransferSnapshot } from '../domain/user-transfer-snapshot';

@Injectable()
export class ExportUsersUseCase {
    constructor(private readonly query: UserTransferExportQuery) {}

    execute(): Promise<UserTransferSnapshot> {
        return this.query.snapshot();
    }
}
