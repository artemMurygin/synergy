export interface EnqueueStepOptions {
    /** Следующая страница уже идущей задачи: ставится перед ожидающими первыми шагами других задач. */
    continuation?: boolean;
}

export abstract class ScreeningQueuePort {
    /** Ставит шаг задачи в очередь `recruiting-screening`. */
    abstract enqueueStep(
        screeningId: string,
        delayMs?: number,
        options?: EnqueueStepOptions,
    ): Promise<void>;
}
