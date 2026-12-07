import { WorkspaceError, WorkspaceErrorCode } from './errors';

export type ConversionFormat = 'pdf' | 'docx' | 'xlsx';

const ALLOWED: readonly (readonly [string, ConversionFormat])[] = [
    ['xlsx', 'pdf'],
    ['docx', 'pdf'],
    ['doc', 'pdf'],
    ['xls', 'pdf'],
    ['doc', 'docx'],
    ['xls', 'xlsx'],
];

/** Допустимая пара «формат источника -> целевой формат» конвертации. */
export class ConversionTarget {
    private constructor(
        readonly sourceExt: string,
        readonly target: ConversionFormat,
    ) {
        Object.freeze(this);
    }

    static for(sourceExt: string, target: string): ConversionTarget {
        const ext = sourceExt.replace(/^\./, '').toLowerCase();
        const pair = ALLOWED.find(([from, to]) => from === ext && to === target);
        if (pair === undefined) {
            const pairs = ALLOWED.map(([from, to]) => `${from} -> ${to}`).join(', ');
            throw new WorkspaceError(
                WorkspaceErrorCode.InvalidSpec,
                `Конвертация ${ext} -> ${target} не поддерживается. Допустимо: ${pairs}`,
            );
        }
        return new ConversionTarget(pair[0], pair[1]);
    }
}
