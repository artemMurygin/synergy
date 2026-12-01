import type { SiteMonitorAccessPort } from '../domain/ports/site-monitor-access.port';
import { SiteMonitorAccessDeniedError } from './errors';

export interface ReadableActor {
    userId: string;
}

/** Проверка права чтения на каждый вызов; без права — SiteMonitorAccessDeniedError. */
export async function loadReadableActor(
    access: SiteMonitorAccessPort,
    userId: string,
): Promise<ReadableActor> {
    if (!(await access.canRead(userId))) throw new SiteMonitorAccessDeniedError();
    return { userId };
}
