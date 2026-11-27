import type { Readable } from 'node:stream';
import { Injectable } from '@nestjs/common';
import { ShotNotFoundError } from '../domain/errors';
import { ShotStoragePort } from '../domain/ports/shot-storage.port';
import { ShotUrlSignerPort } from '../domain/ports/shot-url-signer.port';
import { SiteMonitorReportQueryPort } from './ports/site-monitor-report-query.port';

/** Выдача PNG блока по подписанному токену; без входа, доступ даёт сам токен. */
@Injectable()
export class OpenBlockShotUseCase {
    constructor(
        private readonly signer: ShotUrlSignerPort,
        private readonly query: SiteMonitorReportQueryPort,
        private readonly storage: ShotStoragePort,
    ) {}

    async execute(command: { token: string }): Promise<{ stream: Readable }> {
        const claims = this.signer.verify(command.token);
        if (claims === null) throw new ShotNotFoundError();
        const shot = await this.query.findPublishedShot(
            claims.cardRowId,
            claims.blockKey,
            claims.side,
        );
        if (shot?.objectKey == null) throw new ShotNotFoundError();
        const stream = await this.storage.get(shot.objectKey);
        if (stream === null) throw new ShotNotFoundError();
        return { stream };
    }
}
