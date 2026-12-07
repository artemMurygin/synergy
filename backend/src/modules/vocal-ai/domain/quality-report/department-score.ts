import type { QualityScore } from './quality-score';
import type { SalesDepartment } from './sales-department';

/** Строка рейтинга: отдел, оценка, число оценённых звонков. Неизменяема. */
export class DepartmentScore {
    private constructor(
        readonly department: SalesDepartment,
        readonly score: QualityScore,
        readonly calls: number,
    ) {
        Object.freeze(this);
    }

    static create(
        department: SalesDepartment,
        score: QualityScore,
        calls: number,
    ): DepartmentScore {
        return new DepartmentScore(department, score, calls);
    }
}
