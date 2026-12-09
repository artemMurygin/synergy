/** Атомарное выполнение нескольких записей (вердикты и прогресс задачи). */
export abstract class UnitOfWorkPort {
    abstract run<T>(work: () => Promise<T>): Promise<T>;
}
