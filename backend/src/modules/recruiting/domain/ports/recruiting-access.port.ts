export abstract class RecruitingAccessPort {
    /** Право `recruiting.screen`, свежий вызов каждый раз. */
    abstract canScreen(userId: string): Promise<boolean>;
}
