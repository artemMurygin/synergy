export abstract class ScreeningQueuePort {
    /** Ставит шаг задачи в очередь `recruiting-screening`. */
    abstract enqueueStep(screeningId: string, delayMs?: number): Promise<void>;
}
