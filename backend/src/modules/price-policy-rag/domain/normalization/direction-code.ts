import { normalizeEmpty } from './empty-value';

export interface NormalizedDirectionCode {
    readonly code: string | null;
    readonly warning?: 'direction_code';
}

const GOOGLE_DATE = /^20(\d{2})-(\d{2})-(\d{2})$/;
const DIRECTION = /^\d{1,2}\.\d{1,2}\.\d{1,2}$/;

/** N3, N3a, N3b: код направления. Дата Google -> DD.MM.YY, NN.NN.NN и N.N.N как есть, прочее как есть + предупреждение. */
export function normalizeDirectionCode(raw: string): NormalizedDirectionCode {
    const value = normalizeEmpty(raw);
    if (value === null) return { code: null };
    const date = GOOGLE_DATE.exec(value);
    if (date) return { code: `${date[3]}.${date[2]}.${date[1]}` };
    if (DIRECTION.test(value)) return { code: value };
    return { code: value, warning: 'direction_code' };
}
