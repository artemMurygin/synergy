import type { BlockKey } from './block-key';
import { BlockShot, type ShotSide, type ShotUnavailableReason } from './block-shot';
import type { CardKey } from './card-key';
import { InvalidRunTransitionError, RunNotUploadingError, ShotNotExpectedError } from './errors';
import type { ReportDate } from './report-date';

export const RUN_STATUSES = ['uploading', 'published', 'superseded'] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

const TRANSITIONS: Record<RunStatus, readonly RunStatus[]> = {
    uploading: ['published'],
    published: ['superseded'],
    superseded: [],
};

export const RunStatus = {
    canMove(from: RunStatus, to: RunStatus): boolean {
        return TRANSITIONS[from].includes(to);
    },
};

export interface RunHeader {
    pagesChecked: number;
    added: number;
    removed: number;
    changedPages: number;
    cards: number;
    sharedFiltered: { appeared: number; disappeared: number; pagesTotal: number };
    ignoredByRules: number;
}

export interface ReliabilitySummary {
    notDownloaded: number;
    doubtful: number;
}

export interface MonitorRunProps {
    id: string;
    date: ReportDate;
    oldDate: ReportDate | null;
    status: RunStatus;
    header: RunHeader;
    reliabilitySummary: ReliabilitySummary;
    createdAt: Date;
    publishedAt: Date | null;
    shotsPurgedAt: Date | null;
    shots: BlockShot[];
}

export interface CreateUploadingInput {
    id: string;
    date: ReportDate;
    oldDate: ReportDate | null;
    header: RunHeader;
    reliabilitySummary: ReliabilitySummary;
    now: Date;
    shots: {
        cardKey: CardKey;
        blockKey: BlockKey;
        side: ShotSide;
        unavailable: ShotUnavailableReason | null;
    }[];
}

/** Прогон (отчёт дня): загрузка, публикация, замена. */
export class MonitorRun {
    private constructor(private readonly props: MonitorRunProps) {}

    static createUploading(input: CreateUploadingInput): MonitorRun {
        return new MonitorRun({
            id: input.id,
            date: input.date,
            oldDate: input.oldDate,
            status: 'uploading',
            header: input.header,
            reliabilitySummary: input.reliabilitySummary,
            createdAt: input.now,
            publishedAt: null,
            shotsPurgedAt: null,
            shots: input.shots.map((shot) => BlockShot.create(shot)),
        });
    }

    static restore(props: MonitorRunProps): MonitorRun {
        return new MonitorRun({ ...props, shots: [...props.shots] });
    }

    get id(): string {
        return this.props.id;
    }
    get date(): ReportDate {
        return this.props.date;
    }
    get oldDate(): ReportDate | null {
        return this.props.oldDate;
    }
    get status(): RunStatus {
        return this.props.status;
    }
    get header(): RunHeader {
        return this.props.header;
    }
    get reliabilitySummary(): ReliabilitySummary {
        return this.props.reliabilitySummary;
    }
    get createdAt(): Date {
        return this.props.createdAt;
    }
    get publishedAt(): Date | null {
        return this.props.publishedAt;
    }
    get shotsPurgedAt(): Date | null {
        return this.props.shotsPurgedAt;
    }
    get shots(): readonly BlockShot[] {
        return this.props.shots;
    }

    /** Принимает PNG только в `uploading` и только для ожидаемого снимка; повтор заменяет. */
    acceptShot(
        cardKey: CardKey,
        blockKey: BlockKey,
        side: ShotSide,
        objectKey: string,
        sizeBytes: number,
    ): void {
        if (this.props.status !== 'uploading') {
            throw new RunNotUploadingError(this.props.id);
        }
        const shot = this.props.shots.find((candidate) =>
            candidate.matches(cardKey, blockKey, side),
        );
        if (shot?.expected !== true) {
            throw new ShotNotExpectedError(cardKey.value, blockKey.value, side);
        }
        shot.upload(objectKey, sizeBytes);
    }

    /** Идемпотентна для опубликованного прогона; вытесненный публиковать нельзя. */
    publish(now: Date): { missingShots: number } {
        if (this.props.status === 'published') {
            return { missingShots: this.countNotUploaded() };
        }
        if (!RunStatus.canMove(this.props.status, 'published')) {
            throw new RunNotUploadingError(this.props.id);
        }
        for (const shot of this.props.shots) {
            if (shot.isMissing) shot.markNotUploaded();
        }
        this.props.status = 'published';
        this.props.publishedAt = now;
        return { missingShots: this.countNotUploaded() };
    }

    supersede(): void {
        if (!RunStatus.canMove(this.props.status, 'superseded')) {
            throw new InvalidRunTransitionError(this.props.status, 'superseded');
        }
        this.props.status = 'superseded';
    }

    /** Снимки опубликованного прогона после срока хранения: `expired` и отметка очистки. */
    purgeShots(now: Date): void {
        for (const shot of this.props.shots) shot.expire();
        this.props.shotsPurgedAt = now;
    }

    private countNotUploaded(): number {
        return this.props.shots.filter((shot) => shot.unavailable === 'not_uploaded').length;
    }
}
