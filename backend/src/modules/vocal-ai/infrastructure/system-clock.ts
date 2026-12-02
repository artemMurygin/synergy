import { Injectable } from '@nestjs/common';
import { ClockPort } from '../domain/ports/clock.port';

@Injectable()
export class SystemClock extends ClockPort {
    now(): Date {
        return new Date();
    }
}
