import type { Readable } from 'node:stream';

export abstract class ShotStoragePort {
    /** Кладёт PNG по ключу; лимит 5 МБ, при превышении бросает ошибку размера. */
    abstract put(key: string, stream: Readable): Promise<{ sizeBytes: number }>;
    /** null, если объекта нет. */
    abstract get(key: string): Promise<Readable | null>;
    /** Удаляет один объект; отсутствующий не ошибка. */
    abstract delete(key: string): Promise<void>;
    /** Удаляет все объекты `site-monitor/<runId>/`. */
    abstract deleteRunPrefix(runId: string): Promise<void>;
}
