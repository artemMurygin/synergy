import { ArgumentInvalidError } from '../../../shared/errors';

export class InvalidReportDateError extends ArgumentInvalidError {}

const FORMAT = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

/** Дата отчёта YYYY-MM-DD: формат и реальность проверены при создании. */
export class ReportDate {
    private constructor(readonly value: string) {}

    static parse(raw: string): ReportDate {
        const match = FORMAT.exec(raw);
        if (match === null) {
            throw new InvalidReportDateError(`Report date must be YYYY-MM-DD: ${raw}`);
        }
        const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
        const utc = new Date(Date.UTC(year, month - 1, day));
        if (
            utc.getUTCFullYear() !== year ||
            utc.getUTCMonth() !== month - 1 ||
            utc.getUTCDate() !== day
        ) {
            throw new InvalidReportDateError(`Report date does not exist: ${raw}`);
        }
        return new ReportDate(raw);
    }

    minusDays(days: number): ReportDate {
        const shifted = new Date(this.toUtcMs() - days * MS_PER_DAY);
        return new ReportDate(shifted.toISOString().slice(0, 10));
    }

    compareTo(other: ReportDate): number {
        if (this.value === other.value) return 0;
        return this.value < other.value ? -1 : 1;
    }

    isBefore(other: ReportDate): boolean {
        return this.compareTo(other) < 0;
    }

    equals(other: ReportDate): boolean {
        return this.value === other.value;
    }

    toString(): string {
        return this.value;
    }

    private toUtcMs(): number {
        return Date.parse(`${this.value}T00:00:00Z`);
    }
}
