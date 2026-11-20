import { AggregateRoot } from '../../../../shared/ddd';
import { ArgumentInvalidError } from '../../../../shared/errors';
import type { CallCustomFields } from '../value-objects/call-custom-fields.value-object';
import { CallDetailVersion } from '../value-objects/call-detail-version.value-object';
import type { CallFileInfo } from '../value-objects/call-file-info.value-object';
import { CallId } from '../value-objects/call-id.value-object';
import type { CallSpeechStats } from '../value-objects/call-speech-stats.value-object';
import type { CallGroupScore } from './call-group-score.entity';
import type { CallMetricScore } from './call-metric-score.entity';
import type { CallSummary } from './call-summary.entity';
import type { CallTag } from './call-tag.entity';

/**
 * Названия справочных записей, пришедшие вместе с данными звонка. Не часть снимка оценки и не
 * сохраняются в звонке: репозиторий использует их только при создании отсутствующей записи
 * справочника, чтобы она не получила в качестве названия собственный id.
 */
export interface CallReferenceHints {
    readonly metricTitles: ReadonlyMap<string, string>;
    readonly groupNames: ReadonlyMap<string, string>;
    readonly tagTitles: ReadonlyMap<string, string>;
    readonly tagValueTexts: ReadonlyMap<string, string>;
    readonly summaryTitles: ReadonlyMap<string, string>;
}

export const EMPTY_CALL_REFERENCE_HINTS: CallReferenceHints = {
    metricTitles: new Map(),
    groupNames: new Map(),
    tagTitles: new Map(),
    tagValueTexts: new Map(),
    summaryTitles: new Map(),
};

export interface CallProps {
    projectId: string;
    manager: string | null;
    managerExternalId: string | null;
    client: string | null;
    callType: string | null;
    connectionTitle: string | null;
    spaceId: number | null;
    callCreatedAt: Date | null;
    callCompletedAt: Date | null;
    scoredAt: Date | null;
    rescoredAt: Date | null;
    durationSeconds: number | null;
    mark: number | null;
    totalScore: number | null;
    maxScore: number | null;
    file: CallFileInfo;
    speech: CallSpeechStats;
    emotions: unknown;
    isTranscription: boolean;
    isScored: boolean;
    transcriptionFailedAttempts: number;
    customFields: CallCustomFields;
    detailSyncedAt: Date | null;
    detailVersion: CallDetailVersion | null;
    metricScores: CallMetricScore[];
    groupScores: CallGroupScore[];
    tags: CallTag[];
    summaries: CallSummary[];
    referenceHints: CallReferenceHints;
}

export interface CreateCallProps extends Omit<
    CallProps,
    | 'detailSyncedAt'
    | 'detailVersion'
    | 'metricScores'
    | 'groupScores'
    | 'tags'
    | 'summaries'
    | 'referenceHints'
> {
    callId: CallId;
    detailSyncedAt?: Date | null;
    detailVersion?: CallDetailVersion | null;
    referenceHints?: CallReferenceHints;
}

export class Call extends AggregateRoot<CallProps> {
    static create({
        callId,
        detailSyncedAt = null,
        detailVersion = null,
        referenceHints = EMPTY_CALL_REFERENCE_HINTS,
        ...props
    }: CreateCallProps): Call {
        return new Call({
            id: String(callId.value),
            props: {
                ...props,
                detailSyncedAt,
                detailVersion,
                metricScores: [],
                groupScores: [],
                tags: [],
                summaries: [],
                referenceHints,
            },
        });
    }

    get callId(): CallId {
        return new CallId(Number(this.id));
    }

    get projectId(): string {
        return this.props.projectId;
    }

    get manager(): string | null {
        return this.props.manager;
    }

    get managerExternalId(): string | null {
        return this.props.managerExternalId;
    }

    get connectionTitle(): string | null {
        return this.props.connectionTitle;
    }

    get spaceId(): number | null {
        return this.props.spaceId;
    }

    get mark(): number | null {
        return this.props.mark;
    }

    get file(): CallFileInfo {
        return this.props.file;
    }

    get speech(): CallSpeechStats {
        return this.props.speech;
    }

    get emotions(): unknown {
        return this.props.emotions;
    }

    get isTranscription(): boolean {
        return this.props.isTranscription;
    }

    get isScored(): boolean {
        return this.props.isScored;
    }

    get transcriptionFailedAttempts(): number {
        return this.props.transcriptionFailedAttempts;
    }

    get customFields(): CallCustomFields {
        return this.props.customFields;
    }

    get detailSyncedAt(): Date | null {
        return this.props.detailSyncedAt === null ? null : new Date(this.props.detailSyncedAt);
    }

    /** Версия оценки, с которой детализация была загружена в последний раз. */
    get detailVersion(): CallDetailVersion | null {
        return this.props.detailVersion;
    }

    /** Версия детализации, соответствующая текущим данным карточки. */
    get currentDetailVersion(): CallDetailVersion {
        return new CallDetailVersion({
            scoredAt: this.props.scoredAt,
            rescoredAt: this.props.rescoredAt,
            isTranscription: this.props.isTranscription,
        });
    }

    get client(): string | null {
        return this.props.client;
    }

    get callType(): string | null {
        return this.props.callType;
    }

    get callCreatedAt(): Date | null {
        return this.props.callCreatedAt;
    }

    get callCompletedAt(): Date | null {
        return this.props.callCompletedAt;
    }

    get scoredAt(): Date | null {
        return this.props.scoredAt;
    }

    get rescoredAt(): Date | null {
        return this.props.rescoredAt;
    }

    get durationSeconds(): number | null {
        return this.props.durationSeconds;
    }

    get totalScore(): number | null {
        return this.props.totalScore;
    }

    get maxScore(): number | null {
        return this.props.maxScore;
    }

    get metricScores(): readonly CallMetricScore[] {
        return this.props.metricScores;
    }

    get groupScores(): readonly CallGroupScore[] {
        return this.props.groupScores;
    }

    get tags(): readonly CallTag[] {
        return this.props.tags;
    }

    get summaries(): readonly CallSummary[] {
        return this.props.summaries;
    }

    get referenceHints(): CallReferenceHints {
        return this.props.referenceHints;
    }

    setReferenceHints(hints: CallReferenceHints): void {
        this.props.referenceHints = hints;
    }

    /**
     * Нужна ли загрузка детализации. `stored` - версия, с которой детализация сохранена в БД:
     * `null` для нового звонка и для звонка без детализации (`detail_synced_at IS NULL`).
     */
    needsDetail(stored: CallDetailVersion | null): boolean {
        if (stored === null) {
            return true;
        }
        return !stored.equals(this.currentDetailVersion);
    }

    /** Отмечает, что детализация загружена в момент `at` для версии `version`. */
    markDetailSynced(at: Date, version: CallDetailVersion): void {
        this.props.detailSyncedAt = new Date(at);
        this.props.detailVersion = version;
        this.touch();
    }

    /**
     * Полностью заменяет дочерние записи звонка. Дубликаты внутри набора отбрасываются
     * (остаётся последнее вхождение): метрики по metricId, группы по groupId, значения тегов
     * по tagValueId (несколько значений одного тега допустимы), саммари по summaryTypeId.
     */
    replaceChildren(
        metricScores: readonly CallMetricScore[],
        groupScores: readonly CallGroupScore[],
        tags: readonly CallTag[],
        summaries: readonly CallSummary[],
    ): void {
        this.assertOwnership([...metricScores, ...groupScores, ...tags, ...summaries]);
        this.props.metricScores = deduplicateByKey(metricScores, (score) => score.metricId);
        this.props.groupScores = deduplicateByKey(groupScores, (score) => score.groupId);
        this.props.tags = deduplicateByKey(tags, (tag) => tag.tagValueId);
        this.props.summaries = deduplicateByKey(summaries, (summary) => summary.summaryTypeId);
        this.touch();
    }

    validate(): void {
        if (this.props.projectId.trim() === '') {
            throw new ArgumentInvalidError('Call projectId must not be blank');
        }
    }

    private assertOwnership(children: readonly { callId: number }[]): void {
        const ownCallId = this.callId.value;
        if (!children.every((child) => child.callId === ownCallId)) {
            throw new ArgumentInvalidError('Call children must belong to this callId');
        }
    }
}

function deduplicateByKey<TChild>(
    items: readonly TChild[],
    getKey: (item: TChild) => string,
): TChild[] {
    const lastByKey = new Map<string, TChild>();
    for (const item of items) {
        lastByKey.set(getKey(item), item);
    }
    return [...lastByKey.values()];
}
