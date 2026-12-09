import { ClockPort } from '../domain/ports/clock.port';

export class SystemClock extends ClockPort {
    now(): Date {
        return new Date();
    }
}
