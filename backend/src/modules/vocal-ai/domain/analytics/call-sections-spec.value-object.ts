import { ArgumentInvalidError } from '../../../../shared/errors';

export const CALL_SECTIONS = ['main', 'metrics', 'groups', 'tags', 'summaries'] as const;
export type CallSection = (typeof CALL_SECTIONS)[number];

export interface CallSectionsSpecProps {
    sections?: CallSection[];
}

/** Какие разделы карточки звонка вернуть. Расшифровка в карточку не входит. */
export class CallSectionsSpec {
    readonly sections: readonly CallSection[];

    private constructor(sections: CallSection[]) {
        this.sections = sections;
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
        return new CallSectionsSpec([...new Set(raw)]);
    }
}
