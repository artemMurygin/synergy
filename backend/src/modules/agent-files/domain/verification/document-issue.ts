export type IssueSource = 'deterministic' | 'visual';

export interface DocumentIssueProps {
    source: IssueSource;
    kind: string;
    /** Номер страницы или слайда (с 1). */
    page: number | null;
    /** Лист и ячейка A1 или иное место. */
    location: string | null;
    description: string;
}

/** Замечание к офисному файлу, найденное проверкой. */
export class DocumentIssue {
    private constructor(
        readonly source: IssueSource,
        readonly kind: string,
        readonly page: number | null,
        readonly location: string | null,
        readonly description: string,
    ) {}

    static of(props: DocumentIssueProps): DocumentIssue {
        return new DocumentIssue(
            props.source,
            props.kind,
            props.page,
            props.location,
            props.description,
        );
    }

    toText(): string {
        const where = [
            this.location,
            this.page !== null ? `страница/слайд ${String(this.page)}` : null,
        ].filter((x): x is string => x !== null);
        const prefix = where.length > 0 ? `[${where.join(', ')}] ` : '';
        return `${prefix}${this.kind}: ${this.description}`;
    }
}

export const STRUCTURE_ISSUE_KIND = 'файл повреждён';

/** Дефект структуры OOXML-пакета: «файл повреждён: <причина>». */
export const OoxmlStructureIssue = {
    of(reason: string): DocumentIssue {
        return DocumentIssue.of({
            source: 'deterministic',
            kind: STRUCTURE_ISSUE_KIND,
            page: null,
            location: null,
            description: reason,
        });
    },
};
