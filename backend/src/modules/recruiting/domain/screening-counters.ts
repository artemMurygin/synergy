import { InvalidScreeningCountersError } from './errors';

export interface ScreeningCountersInput {
    viewed: number;
    evaluated: number;
    matched: number;
    written: number;
}

/** Счётчики задачи: written <= matched <= evaluated, все неотрицательные целые. */
export class ScreeningCounters {
    private constructor(
        readonly viewed: number,
        readonly evaluated: number,
        readonly matched: number,
        readonly written: number,
    ) {}

    static zero(): ScreeningCounters {
        return new ScreeningCounters(0, 0, 0, 0);
    }

    static create(input: ScreeningCountersInput): ScreeningCounters {
        for (const [name, value] of Object.entries(input)) {
            if (!Number.isInteger(value) || value < 0) {
                throw new InvalidScreeningCountersError(
                    `Счётчик ${name} должен быть неотрицательным целым`,
                );
            }
        }
        if (input.written > input.matched || input.matched > input.evaluated) {
            throw new InvalidScreeningCountersError(
                'Нарушено условие written <= matched <= evaluated',
            );
        }
        return new ScreeningCounters(input.viewed, input.evaluated, input.matched, input.written);
    }

    add(delta: ScreeningCountersInput): ScreeningCounters {
        return ScreeningCounters.create({
            viewed: this.viewed + delta.viewed,
            evaluated: this.evaluated + delta.evaluated,
            matched: this.matched + delta.matched,
            written: this.written + delta.written,
        });
    }
}
