export interface EssayCheckQueue {
    enqueue(checkId: string): Promise<void>;
}
