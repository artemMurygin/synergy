/** Оценка качества в целых десятых процента (76,3% -> 763). */
export class QualityScore {
    private constructor(readonly tenths: number) {
        Object.freeze(this);
    }

    /** Округление half-up до 0,1; через строку с эпсилоном, чтобы 76,25 не давало 76,2 из-за float. */
    static fromPercent(percent: number): QualityScore {
        if (!Number.isFinite(percent)) {
            throw new Error('QualityScore: процент должен быть конечным числом');
        }
        const tenths = Math.floor(percent * 10 + 0.5 + 1e-9);
        return new QualityScore(tenths);
    }

    static fromTenths(tenths: number): QualityScore {
        if (!Number.isInteger(tenths)) {
            throw new Error('QualityScore: десятые должны быть целым числом');
        }
        return new QualityScore(tenths);
    }

    get percent(): number {
        return this.tenths / 10;
    }

    /** Разность в десятых: this - other. */
    minus(other: QualityScore): number {
        return this.tenths - other.tenths;
    }
}
