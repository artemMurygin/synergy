import { Injectable } from '@nestjs/common';
import type { Readable } from 'node:stream';
import { ObjectStoragePort } from '../../../files/domain/ports/object-storage.port';
import { ShotStoragePort } from '../../domain/ports/shot-storage.port';
import { SiteMonitorSettings } from '../../application/ports/site-monitor-settings.port';

const MB = 1024 * 1024;

/** Снимки блоков поверх общего S3: ключи `site-monitor/<runId>/<cardKey>/<blockKey>-<side>-<attemptId>.png`. */
@Injectable()
export class S3ShotStorage extends ShotStoragePort {
    constructor(
        private readonly objects: ObjectStoragePort,
        private readonly settings: SiteMonitorSettings,
    ) {
        super();
    }

    /** Сверх лимита бросает `FileTooLargeError` и не оставляет объекта. */
    put(key: string, stream: Readable): Promise<{ sizeBytes: number }> {
        return this.objects.put(stream, {
            key,
            contentType: 'image/png',
            maxBytes: this.settings.maxShotMb * MB,
        });
    }

    get(key: string): Promise<Readable | null> {
        return this.objects.get(key);
    }

    delete(key: string): Promise<void> {
        return this.objects.delete(key);
    }

    deleteRunPrefix(runId: string): Promise<void> {
        return this.objects.deleteByPrefix(`site-monitor/${runId}/`);
    }
}
