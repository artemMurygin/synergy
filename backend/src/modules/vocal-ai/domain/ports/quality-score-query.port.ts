export interface QualityScoreAverage {
    percent: number;
    calls: number;
}

export interface DepartmentQualityScoreAverage extends QualityScoreAverage {
    /** Значение поля «ОП» (field3) после btrim, как в VocalAI. */
    fieldValue: string;
}

export interface QualityScoresForPeriod {
    /** null, если оценённых звонков нет. */
    company: QualityScoreAverage | null;
    departments: DepartmentQualityScoreAverage[];
}

export abstract class QualityScoreQueryPort {
    /** Средние проценты выполнения группы критериев `metricGroupId` по звонкам проекта за [from, to). */
    abstract scoresForPeriod(
        projectId: string,
        metricGroupId: string,
        from: Date,
        to: Date,
    ): Promise<QualityScoresForPeriod>;
}
