import { type Screening } from '../screening';

export abstract class ScreeningRepositoryPort {
    /** Сквозной номер задачи. */
    abstract nextNumber(): Promise<number>;
    abstract insert(screening: Screening): Promise<void>;
    abstract save(screening: Screening): Promise<void>;
    /** Чужая задача = отсутствующая (null). */
    abstract findOwned(id: string, ownerId: string): Promise<Screening | null>;
    /** Задача владельца по сквозному номеру; чужая = отсутствующая (null). */
    abstract findOwnedByNumber(number: number, ownerId: string): Promise<Screening | null>;
    abstract findLatestOwned(ownerId: string): Promise<Screening | null>;
    /** Задача владельца в статусе queued или running. */
    abstract findActiveOwned(ownerId: string): Promise<Screening | null>;
    abstract findById(id: string): Promise<Screening | null>;
}
