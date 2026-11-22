import { ArgumentInvalidError } from '../../../../shared/errors';

export const CALL_SECTIONS = [
    'main',
    'metrics',
    'groups',
    'tags',
    'summaries',
    'transcript',
] as const;
export type CallSection = (typeof CALL_SECTIONS)[number];
export const TRANSCRIPT_MODES = ['full', 'around_metric', 'around_query'] as const;
export type TranscriptMode = (typeof TRANSCRIPT_MODES)[number];
export const TRANSCRIPT_DEFAULT_WINDOW = 2;
export const TRANSCRIPT_MAX_WINDOW = 10;

export interface TranscriptSpecProps {
    mode?: TranscriptMode;
    metricId?: string;
    query?: string;
    window?: number;
}
export interface TranscriptSpec {
    mode: TranscriptMode;
    metricId?: string;
    query?: string;
    window: number;
}
export interface CallSectionsSpecProps {
    sections?: CallSection[];
    transcript?: TranscriptSpecProps;
}

/** Какие разделы карточки звонка вернуть и как выбирать фрагмент транскрипции. */
export class CallSectionsSpec {
    readonly sections: readonly CallSection[];
    readonly transcript: TranscriptSpec;

    private constructor(sections: CallSection[], transcript: TranscriptSpec) {
        this.sections = sections;
        this.transcript = transcript;
        Object.freeze(this);
    }

    static create(props: CallSectionsSpecProps): CallSectionsSpec {
        const raw =
            props.sections !== undefined && props.sections.length > 0
                ? props.sections
                : ['main' as CallSection];
        for (const s of raw) {
            if (!(CALL_SECTIONS as readonly string[]).includes(s)) {
                throw new ArgumentInvalidError(
                    `sections: неизвестный раздел ${s}, допустимы ${CALL_SECTIONS.join(', ')}`,
                );
            }
        }
        const t = props.transcript ?? {};
        const mode = t.mode ?? 'full';
        if (!(TRANSCRIPT_MODES as readonly string[]).includes(mode)) {
            throw new ArgumentInvalidError(
                `transcript.mode: допустимы ${TRANSCRIPT_MODES.join(', ')}, получено ${mode}`,
            );
        }
        const window = t.window ?? TRANSCRIPT_DEFAULT_WINDOW;
        if (!Number.isInteger(window) || window < 0 || window > TRANSCRIPT_MAX_WINDOW) {
            throw new ArgumentInvalidError(
                `transcript.window: целое от 0 до ${String(TRANSCRIPT_MAX_WINDOW)}, получено ${String(window)}`,
            );
        }
        if (mode === 'around_metric' && (t.metricId === undefined || t.metricId === '')) {
            throw new ArgumentInvalidError('transcript.mode around_metric требует metricId');
        }
        if (mode === 'around_query' && (t.query === undefined || t.query.trim() === '')) {
            throw new ArgumentInvalidError('transcript.mode around_query требует query');
        }
        const transcript: TranscriptSpec = { mode, window };
        if (mode === 'around_metric') transcript.metricId = t.metricId;
        if (mode === 'around_query') transcript.query = t.query;
        return new CallSectionsSpec([...new Set(raw)], transcript);
    }
}
