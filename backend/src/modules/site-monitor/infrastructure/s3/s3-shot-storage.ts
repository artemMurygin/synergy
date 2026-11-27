import { Injectable } from '@nestjs/common';
import type { Readable } from 'node:stream';
import { ObjectStoragePort } from '../../../files/domain/ports/object-storage.port';
import { ShotStoragePort } from '../../domain/ports/shot-storage.port';
import { SITE_MONITOR_CONFIG } from '../../site-monitor.config';

const MB = 1024 * 1024;

/** Снимки блоков поверх общего S3: ключи `site-monitor/<runId>/<cardKey>/<blockKey>-<side>.png`. */
@Injectable()
export class S3ShotStorage extends ShotStoragePort {
    constructor(private readonly objects: ObjectStoragePort) {
        super();
    }

    /** Сверх лимита бросает `FileTooLargeError` и не оставляет объекта. */
    put(key: string, stream: Readable): Promise<{ sizeBytes: number }> {
        return this.objects.put(stream, {
            key,
            contentType: 'image/png',
            maxBytes: SITE_MONITOR_CONFIG.base.maxShotMb * MB,
        });
    }

    get(key: string): Promise<Readable | null> {
        return this.objects.get(key);
    }

    deleteRunPrefix(runId: string): Promise<void> {
        return this.objects.deleteByPrefix(`site-monitor/${runId}/`);
    }
}
