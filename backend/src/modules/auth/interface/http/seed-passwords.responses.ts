import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { SeedPasswordBatch, SeedPasswordEntry } from '../../domain/seed-password';

export class SeedPasswordEntryResponse {
    @ApiProperty({ example: '2cdc8ab1-6d50-49cc-ba14-54e4ac7ec231' })
    readonly userId: string;

    @ApiProperty({ example: 'ivanov' })
    readonly login: string;

    @ApiPropertyOptional({ example: 'Иванов Иван Петрович' })
    readonly fullName?: string;

    @ApiPropertyOptional({ example: 'ivanov@example.com' })
    readonly email?: string;

    @ApiProperty({ description: 'Shown once; the employee must change it at first login' })
    readonly temporaryPassword: string;

    constructor(entry: SeedPasswordEntry) {
        this.userId = entry.userId;
        this.login = entry.login;
        if (entry.fullName !== undefined) this.fullName = entry.fullName;
        if (entry.email !== undefined) this.email = entry.email;
        this.temporaryPassword = entry.temporaryPassword;
    }
}

export class SeedPasswordsResponse {
    @ApiProperty({ example: '2026-11-25T10:00:00.000Z', description: 'First write of the file' })
    readonly createdAt: string;

    @ApiProperty({ example: '2026-11-25T10:05:00.000Z', description: 'Last merge into the file' })
    readonly updatedAt: string;

    @ApiProperty({ example: 2 })
    readonly count: number;

    @ApiProperty({ type: [SeedPasswordEntryResponse] })
    readonly passwords: SeedPasswordEntryResponse[];

    constructor(batch: SeedPasswordBatch) {
        this.createdAt = batch.createdAt;
        this.updatedAt = batch.updatedAt;
        this.count = batch.passwords.length;
        this.passwords = batch.passwords.map((entry) => new SeedPasswordEntryResponse(entry));
    }
}
