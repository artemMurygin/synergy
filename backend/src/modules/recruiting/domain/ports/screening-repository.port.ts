import { type Screening } from '../screening';

export abstract class ScreeningRepositoryPort {
    /** Сквозной номер задачи. */
    abstract nextNumber(): Promise<number>;
    abstract insert(screening: Screening): Promise<void>;
    /**
     * Сохраняет состояние незавершённой задачи; `false`, если она уже в конечном статусе
     * (конечный статус не меняется). Флаг отмены в хранилище не сбрасывается.
     */
    abstract save(screening: Screening): Promise<boolean>;
    /** Сохраняет отмену queued-задачи; `false`, если статус уже не queued (воркер её запустил). */
    abstract saveCancelledFromQueued(screening: Screening): Promise<boolean>;
    /** Атомарно ставит флаг отмены running-задаче, не трогая остальные поля; `false`, если она не running. */
    abstract markCancelRequested(id: string): Promise<boolean>;
    /** Чужая задача = отсутствующая (null). */
    abstract findOwned(id: string, ownerId: string): Promise<Screening | null>;
    /** Задача владельца по сквозному номеру; чужая = отсутствующая (null). */
    abstract findOwnedByNumber(number: number, ownerId: string): Promise<Screening | null>;
    abstract findLatestOwned(ownerId: string): Promise<Screening | null>;
    /** Задача владельца в статусе queued или running. */
    abstract findActiveOwned(ownerId: string): Promise<Screening | null>;
    /** Все задачи в статусе queued или running (для восстановления после перезапуска). */
    abstract findAllActive(): Promise<Screening[]>;
    abstract findById(id: string): Promise<Screening | null>;
}
