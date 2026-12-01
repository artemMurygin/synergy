import type { BlockKey, BlockKind } from './block-key';
import type { CardKey } from './card-key';
import type { ChangeTag } from './change-tag';
import { InvalidMonitorReportError } from './errors';

export type SummarySource = 'model' | 'template' | 'none';

export interface CardPage {
    url: string;
    title: string;
    /** pathname страницы для фильтра по разделу. */
    path: string;
}

export interface MetaChange {
    field: string;
    old: string | null;
    new: string | null;
}

export interface ChangeBlock {
    key: BlockKey;
    kind: BlockKind;
    title: string;
    heading: string;
    label: string;
    /** jsonb как пришло от монитора. */
    textDiff: unknown;
    lines: number;
    preview: string | null;
    textLines: unknown;
    links: unknown;
    images: unknown;
}

export interface ChangeCardProps {
    key: CardKey;
    position: number;
    tag: ChangeTag;
    title: string;
    pages: CardPage[];
    section: string;
    summary: string | null;
    summarySource: SummarySource;
    changesCount: number;
    meta: MetaChange[];
    outside: unknown;
    /** lower(): названия, адреса, описание, заголовки, строки блоков. */
    searchText: string;
    blocks: ChangeBlock[];
}

/** Карточка изменённых страниц «было / стало»; неизменяема после создания. */
export class ChangeCard {
    private constructor(private readonly props: ChangeCardProps) {}

    static create(props: ChangeCardProps): ChangeCard {
        const seen = new Set<string>();
        for (const block of props.blocks) {
            if (seen.has(block.key.value)) {
                throw new InvalidMonitorReportError(
                    `Duplicate block key ${block.key.value} in card ${props.key.value}`,
                );
            }
            seen.add(block.key.value);
        }
        return new ChangeCard({ ...props, pages: [...props.pages], blocks: [...props.blocks] });
    }

    get key(): CardKey {
        return this.props.key;
    }
    get position(): number {
        return this.props.position;
    }
    get tag(): ChangeTag {
        return this.props.tag;
    }
    get title(): string {
        return this.props.title;
    }
    get pages(): readonly CardPage[] {
        return this.props.pages;
    }
    get section(): string {
        return this.props.section;
    }
    get summary(): string | null {
        return this.props.summary;
    }
    get summarySource(): SummarySource {
        return this.props.summarySource;
    }
    get changesCount(): number {
        return this.props.changesCount;
    }
    get meta(): readonly MetaChange[] {
        return this.props.meta;
    }
    get outside(): unknown {
        return this.props.outside;
    }
    get searchText(): string {
        return this.props.searchText;
    }
    get blocks(): readonly ChangeBlock[] {
        return this.props.blocks;
    }
}
