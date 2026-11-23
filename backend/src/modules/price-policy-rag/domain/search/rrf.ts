import type { CardKind } from './card-price';

/** Ссылка на запись каталога во внутренней выборке. */
export interface CandidateRef {
    readonly kind: CardKind;
    /** Внутренний id (наружу не отдаётся). */
    readonly id: string;
}

/** Результат слияния рангов BM25 и вектора (RRF, k=60). */
export interface RankedCandidate extends CandidateRef {
    readonly rrfScore: number;
    readonly summary: string;
}

export const RRF_K = 60;
