import { randomUUID } from 'node:crypto';
import type { FormatGroup } from '../../../../price-policy-rag/domain/search/format-groups';
import type { CatalogEditor } from '../../../domain/catalog-editor';
import { CatalogEditDuplicateError, CatalogEntityInUseError } from '../../../domain/errors';
import type { DictionaryEntry, DictionaryKind } from '../../../domain/dictionary-entry';
import type { EditImpact } from '../../../domain/edit-impact';
import { unmarkedEntity, type EntityMark, type EntityType } from '../../../domain/entity-mark';
import { CatalogEditAccessPort } from '../../../domain/ports/catalog-edit-access.port';
import {
    type CatalogEditorQueryPort,
    type DictionaryEntryRow,
    type DictionaryRows,
    type ImpactEntity,
    type OrganisationRow,
    type QualificationProjectRow,
} from '../../../domain/ports/catalog-editor-query.port';
import { CatalogEditorQueuePort } from '../../../domain/ports/catalog-editor-queue.port';
import {
    CatalogReferenceStorePort,
    type CatalogReferenceTransaction,
    type DictionaryEntryDraft,
    type LockedDictionaryEntry,
    type LockedOrganisation,
    type LockedProject,
} from '../../../domain/ports/catalog-reference-store.port';
import type { QualificationProjectFields } from '../../../domain/qualification-project';
import type { RecordVersion } from '../../../domain/record-version';

export const EDITOR: CatalogEditor = { userId: 'user-1' };

export class FakeAccess extends CatalogEditAccessPort {
    allowed = true;
    calls = 0;

    canEdit(): Promise<boolean> {
        this.calls += 1;
        return Promise.resolve(this.allowed);
    }
}

export class FakeQueue extends CatalogEditorQueuePort {
    readonly rebuilds: { entityType: EntityType; entityId: string }[] = [];
    embeddings = 0;

    enqueueEmbeddings(): Promise<void> {
        this.embeddings += 1;
        return Promise.resolve();
    }

    enqueueRebuild(entityType: EntityType, entityId: string): Promise<void> {
        this.rebuilds.push({ entityType, entityId });
        return Promise.resolve();
    }
}

interface State {
    organisations: Map<string, { id: string; name: string }>;
    projects: Map<string, { id: string; fields: QualificationProjectFields }>;
    dictionaries: Record<DictionaryKind, Map<number, DictionaryEntry>>;
    marks: Map<string, EntityMark>;
}

const markKey = (type: EntityType, key: string): string => `${type}:${key}`;
const usageKey = (entity: string, id: string): string => `${entity}:${id}`;

function emptyState(): State {
    return {
        organisations: new Map(),
        projects: new Map(),
        dictionaries: {
            program_level: new Map(),
            study_format: new Map(),
            admission_base: new Map(),
            course_kind: new Map(),
        },
        marks: new Map(),
    };
}

function cloneState(s: State): State {
    return {
        organisations: new Map(s.organisations),
        projects: new Map(s.projects),
        dictionaries: {
            program_level: new Map(s.dictionaries.program_level),
            study_format: new Map(s.dictionaries.study_format),
            admission_base: new Map(s.dictionaries.admission_base),
            course_kind: new Map(s.dictionaries.course_kind),
        },
        marks: new Map(s.marks),
    };
}

/**
 * Дубль хранилища и чтения организаций, проектов и справочников: всё в памяти,
 * транзакция откатывается при исключении, число ссылок задаётся `setUsage`.
 */
export class InMemoryReferenceData
    extends CatalogReferenceStorePort
    implements CatalogEditorQueryPort
{
    state: State = emptyState();
    private readonly usage = new Map<string, EditImpact>();
    private nextDictionaryId = 100;
    transactions = 0;

    setUsage(entity: string, id: string, usage: Partial<EditImpact>): void {
        this.usage.set(usageKey(entity, id), { programs: 0, courses: 0, ...usage });
    }

    addOrganisation(name: string): string {
        const id = randomUUID();
        this.state.organisations.set(id, { id, name });
        return id;
    }

    addProject(fields: Partial<QualificationProjectFields> & { name: string }): string {
        const id = randomUUID();
        this.state.projects.set(id, {
            id,
            fields: {
                faculty: null,
                intro: null,
                price: null,
                paymentOptions: null,
                duration: null,
                presentation: null,
                curriculum: null,
                shortDescription: null,
                notes: null,
                ...fields,
            },
        });
        return id;
    }

    addEntry(
        kind: DictionaryKind,
        code: string,
        name: string,
        sortOrder = 0,
        groups?: readonly FormatGroup[],
    ): number {
        this.nextDictionaryId += 1;
        const id = this.nextDictionaryId;
        this.state.dictionaries[kind].set(id, {
            id,
            code,
            name,
            sortOrder,
            ...(groups === undefined ? {} : { groups }),
        });
        return id;
    }

    markOf(type: EntityType, key: string): EntityMark | undefined {
        return this.state.marks.get(markKey(type, key));
    }

    setMarkVersion(type: EntityType, key: string, version: RecordVersion): void {
        this.state.marks.set(markKey(type, key), {
            ...unmarkedEntity(type, key),
            version,
        });
    }

    async inTransaction<T>(work: (tx: CatalogReferenceTransaction) => Promise<T>): Promise<T> {
        this.transactions += 1;
        const backup = cloneState(this.state);
        try {
            return await work(this.tx());
        } catch (error) {
            this.state = backup;
            throw error;
        }
    }

    private usageOf(entity: string, id: string): EditImpact {
        return this.usage.get(usageKey(entity, id)) ?? { programs: 0, courses: 0 };
    }

    private markFor(type: EntityType, key: string): EntityMark {
        return this.state.marks.get(markKey(type, key)) ?? unmarkedEntity(type, key);
    }

    private tx(): CatalogReferenceTransaction {
        return {
            lockOrganisation: (id): Promise<LockedOrganisation | null> => {
                const o = this.state.organisations.get(id);
                if (o === undefined) return Promise.resolve(null);
                const u = this.usageOf('organisation', id);
                return Promise.resolve({
                    id,
                    name: o.name,
                    notes: null,
                    programsCount: u.programs,
                    coursesCount: u.courses,
                    mark: this.markFor('organisation', id),
                });
            },
            lockProject: (id): Promise<LockedProject | null> => {
                const p = this.state.projects.get(id);
                if (p === undefined) return Promise.resolve(null);
                return Promise.resolve({
                    id,
                    fields: p.fields,
                    programsCount: this.usageOf('qualification_project', id).programs,
                    mark: this.markFor('qualification_project', id),
                });
            },
            lockDictionaryEntry: (dictionary, id): Promise<LockedDictionaryEntry | null> => {
                const entry = this.state.dictionaries[dictionary].get(id);
                if (entry === undefined) return Promise.resolve(null);
                const u = this.usageOf(dictionary, String(id));
                return Promise.resolve({
                    dictionary,
                    entry,
                    programsCount: u.programs,
                    coursesCount: u.courses,
                    mark: this.markFor(dictionary, String(id)),
                });
            },
            saveOrganisation: ({ id, name }) => {
                const key = name.trim().toLowerCase();
                for (const o of this.state.organisations.values()) {
                    if (o.id !== id && o.name.trim().toLowerCase() === key) {
                        return Promise.reject(
                            new CatalogEditDuplicateError(`организация «${name}»`),
                        );
                    }
                }
                const target = id ?? randomUUID();
                this.state.organisations.set(target, { id: target, name });
                return Promise.resolve(target);
            },
            saveProject: ({ id, fields }) => {
                const target = id ?? randomUUID();
                this.state.projects.set(target, { id: target, fields });
                return Promise.resolve(target);
            },
            saveDictionaryEntry: (dictionary, draft: DictionaryEntryDraft) => {
                for (const e of this.state.dictionaries[dictionary].values()) {
                    if (e.id !== draft.id && e.code === draft.code) {
                        return Promise.reject(new CatalogEditDuplicateError(`код «${draft.code}»`));
                    }
                }
                let id = draft.id;
                if (id === null) {
                    this.nextDictionaryId += 1;
                    id = this.nextDictionaryId;
                }
                this.state.dictionaries[dictionary].set(id, {
                    id,
                    code: draft.code,
                    name: draft.name,
                    sortOrder: draft.sortOrder,
                    ...(draft.groups === null ? {} : { groups: draft.groups }),
                });
                return Promise.resolve(id);
            },
            deleteOrganisation: (id) => {
                const u = this.usageOf('organisation', id);
                if (u.programs + u.courses > 0) {
                    return Promise.reject(
                        new CatalogEntityInUseError('организация', u.programs + u.courses),
                    );
                }
                this.state.organisations.delete(id);
                return Promise.resolve();
            },
            deleteProject: (id) => {
                this.state.projects.delete(id);
                return Promise.resolve();
            },
            deleteDictionaryEntry: (dictionary, id) => {
                this.state.dictionaries[dictionary].delete(id);
                return Promise.resolve();
            },
            bumpMark: (
                entityType,
                entityKey,
                expected,
                editor,
                at,
                isDeleted = false,
            ): Promise<boolean> => {
                const current = this.markFor(entityType, entityKey).version;
                if (!current.equals(expected)) return Promise.resolve(false);
                this.state.marks.set(markKey(entityType, entityKey), {
                    entityType,
                    entityKey,
                    version: expected.next(),
                    updatedAt: at,
                    updatedBy: editor.userId,
                    isDeleted,
                });
                return Promise.resolve(true);
            },
        };
    }

    list(): never {
        throw new Error('не используется в тестах справочников');
    }

    organisations(): Promise<readonly OrganisationRow[]> {
        return Promise.resolve(
            [...this.state.organisations.values()].map((o) => {
                const u = this.usageOf('organisation', o.id);
                return {
                    id: o.id,
                    name: o.name,
                    notes: null,
                    programsCount: u.programs,
                    coursesCount: u.courses,
                    mark: this.markFor('organisation', o.id),
                    updatedByLogin: null,
                };
            }),
        );
    }

    qualificationProjects(): Promise<readonly QualificationProjectRow[]> {
        return Promise.resolve(
            [...this.state.projects.values()].map((p) => ({
                id: p.id,
                faculty: p.fields.faculty,
                name: p.fields.name,
                intro: p.fields.intro,
                price: p.fields.price?.rubles ?? null,
                paymentOptions: p.fields.paymentOptions,
                duration: p.fields.duration,
                presentation: p.fields.presentation,
                curriculum: p.fields.curriculum,
                shortDescription: p.fields.shortDescription,
                notes: p.fields.notes,
                programsCount: this.usageOf('qualification_project', p.id).programs,
                mark: this.markFor('qualification_project', p.id),
                updatedByLogin: null,
            })),
        );
    }

    dictionaries(): Promise<DictionaryRows> {
        const rows = (kind: DictionaryKind): DictionaryEntryRow[] =>
            [...this.state.dictionaries[kind].values()]
                .sort((a, b) => a.sortOrder - b.sortOrder)
                .map((entry) => {
                    const u = this.usageOf(kind, String(entry.id));
                    return {
                        ...entry,
                        usageCount: u.programs + u.courses,
                        mark: this.markFor(kind, String(entry.id)),
                        updatedByLogin: null,
                    };
                });
        return Promise.resolve({
            program_level: rows('program_level'),
            study_format: rows('study_format'),
            admission_base: rows('admission_base'),
            course_kind: rows('course_kind'),
        });
    }

    impact(entity: ImpactEntity, id: string): Promise<EditImpact> {
        return Promise.resolve(this.usageOf(entity, id));
    }

    sourceIdsUsing(): Promise<readonly string[]> {
        return Promise.resolve([]);
    }
}
