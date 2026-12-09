import { InvalidScreeningPlanError } from './errors';
import { type ScreeningCriteria } from './screening-criteria';
import { type SearchParams } from './search-params';
import { type SheetTarget } from './sheet-target';

export const TARGET_MIN = 1;
export const TARGET_MAX = 200;
export const MAX_VIEWED_MIN = 1;
export const MAX_VIEWED_CAP = 2000;
export const DEFAULT_VIEWED_PER_TARGET = 20;
export const TITLE_MAX_LENGTH = 100;

export interface ScreeningPlanInput {
    title: string;
    search: SearchParams;
    criteria: ScreeningCriteria;
    target: number;
    maxViewed?: number;
    sheet: SheetTarget;
}

export class ScreeningPlan {
    private constructor(
        readonly title: string,
        readonly search: SearchParams,
        readonly criteria: ScreeningCriteria,
        readonly target: number,
        readonly maxViewed: number,
        readonly sheet: SheetTarget,
    ) {}

    static create(input: ScreeningPlanInput): ScreeningPlan {
        const violations: string[] = [];
        const title = input.title.trim();
        if (title.length === 0 || title.length > TITLE_MAX_LENGTH) {
            violations.push(`название: от 1 до ${String(TITLE_MAX_LENGTH)} символов`);
        }
        if (!isIntegerInRange(input.target, TARGET_MIN, TARGET_MAX)) {
            violations.push(
                `target: целое в диапазоне ${String(TARGET_MIN)}..${String(TARGET_MAX)}`,
            );
        }
        if (
            input.maxViewed !== undefined &&
            !isIntegerInRange(input.maxViewed, MAX_VIEWED_MIN, MAX_VIEWED_CAP)
        ) {
            violations.push(
                `maxViewed: целое в диапазоне ${String(MAX_VIEWED_MIN)}..${String(MAX_VIEWED_CAP)}`,
            );
        }
        if (violations.length > 0) throw new InvalidScreeningPlanError(violations);

        const maxViewed =
            input.maxViewed ?? Math.min(input.target * DEFAULT_VIEWED_PER_TARGET, MAX_VIEWED_CAP);
        return new ScreeningPlan(
            title,
            input.search,
            input.criteria,
            input.target,
            maxViewed,
            input.sheet,
        );
    }
}

function isIntegerInRange(value: number, min: number, max: number): boolean {
    return Number.isInteger(value) && value >= min && value <= max;
}
