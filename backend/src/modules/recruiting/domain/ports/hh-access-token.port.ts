export abstract class HhAccessTokenPort {
    /** Токен hh или null, если не настроен. Токен не логируется. */
    abstract getAccessToken(): string | null;
}
