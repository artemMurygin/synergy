import { DetailText } from './detail-text';
import { InvalidPriorUsageError } from './errors';

/** Пробовали ли решать задачу ИИ раньше: при «да» уточнение обязательно, при «нет» запрещено. */
export class PriorUsage {
    private constructor(
        readonly used: boolean,
        readonly details: DetailText | null,
    ) {}

    static of(input: { used: boolean; details?: string }): PriorUsage {
        if (input.used) {
            if (input.details === undefined) {
                throw new InvalidPriorUsageError('Prior usage details are required when used');
            }
            return new PriorUsage(true, DetailText.of(input.details));
        }
        if (input.details !== undefined) {
            throw new InvalidPriorUsageError('Prior usage details are not allowed when not used');
        }
        return new PriorUsage(false, null);
    }
}
