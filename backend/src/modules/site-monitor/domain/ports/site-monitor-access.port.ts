export abstract class SiteMonitorAccessPort {
    /** Есть ли у пользователя право `site_monitor.read`. */
    abstract canRead(userId: string): Promise<boolean>;
}
