import { createHash } from 'node:crypto';
import { Injectable, Optional } from '@nestjs/common';
import { AttachmentRef, type AgentRunContext } from '../../../shared/agent-capability';
import { WorkspaceError, WorkspaceErrorCode } from '../domain/errors';
import { OoxmlValidatorPort } from '../domain/ports/ooxml-validator.port';
import type { OoxmlProblem } from '../domain/ooxml-problem';
import type { RecalcReport } from '../domain/recalc-report';
import { UserFilesPort } from '../domain/ports/user-files.port';
import { WorkspaceStoragePort } from '../domain/ports/workspace-storage.port';
import { WorkspaceFileName } from '../domain/workspace-file-name';
import { PublishedFileRegistries } from './published-file-registry';
import { RecalcRegistries } from './recalc-registries';
import { WorkspaceFactory } from './workspace-factory';

export interface PublishFileInput {
    ctx: AgentRunContext;
    name: string;
}

/** Вложение результата публикации; `warnings` — замечания, о которых агент сообщает пользователю. */
export type PublishedFile = AttachmentRef & { warnings?: string[] };

const MAX_WARNING_LOCATIONS = 5;

/** Расширение -> тип содержимого для публикуемых документов (изображения не публикуются). */
const PUBLISHABLE_TYPES: Readonly<Record<string, string>> = Object.freeze({
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    xls: 'application/vnd.ms-excel',
    csv: 'text/csv',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    doc: 'application/msword',
    pdf: 'application/pdf',
    txt: 'text/plain',
});

/**
 * Сохраняет файл рабочей папки как документ пользователя запуска и прикладывает его к ответу.
 * Идемпотентно в запуске: то же имя и тот же хэш содержимого дают прежний fileId.
 */
@Injectable()
export class PublishFileUseCase {
    constructor(
        private readonly factory: WorkspaceFactory,
        private readonly storage: WorkspaceStoragePort,
        private readonly userFiles: UserFilesPort,
        private readonly registries: PublishedFileRegistries,
        @Optional() private readonly validator?: OoxmlValidatorPort,
        @Optional() private readonly recalcs?: RecalcRegistries,
    ) {}

    async execute({ ctx, name }: PublishFileInput): Promise<PublishedFile> {
        const fileName = WorkspaceFileName.of(name);
        const workspace = this.factory.forRun(ctx);
        if (!workspace.has(fileName)) {
            throw new WorkspaceError(WorkspaceErrorCode.NotFound, 'файл не найден');
        }

        const mediaType = mediaTypeOf(fileName.value);
        const content = await this.storage.read(this.factory.workspaceIdOf(ctx), fileName);
        if (content.length === 0) {
            throw new WorkspaceError(
                WorkspaceErrorCode.InvalidSpec,
                'Файл пустой: публиковать нечего',
            );
        }

        const hash = createHash('sha256').update(content).digest('hex');
        const report = this.recalcs?.forRun(ctx).lookup(fileName.value, hash) ?? null;
        const kind = officeKindOf(fileName.value);
        if (kind !== null && this.validator !== undefined) {
            const ignoreCells = report?.notComputed.map((n) => n.cell) ?? [];
            const problems = await this.validator.validate(content, kind, ignoreCells);
            if (problems.length > 0) throw rejection(problems);
        }
        const warnings = kind === 'xlsx' ? formulaWarnings(report) : [];

        const registry = this.registries.forRun(ctx);
        const knownId = registry.find(fileName.value, hash);
        if (knownId !== undefined) {
            const known = ctx.attachments.list().find((a) => a.fileId === knownId);
            if (known !== undefined) return withWarnings(known, warnings);
        }

        const saved = await this.userFiles.saveDocument({
            ownerId: ctx.userId,
            name: fileName.value,
            mediaType,
            buffer: content,
        });
        const ref = AttachmentRef.of({
            fileId: saved.id,
            name: saved.name,
            mediaType: saved.mediaType,
            kind: saved.kind,
            sizeBytes: saved.sizeBytes,
        });
        registry.remember(fileName.value, hash, ref.fileId);
        ctx.attachments.add(ref);
        return withWarnings(ref, warnings);
    }
}

function mediaTypeOf(name: string): string {
    const dot = name.lastIndexOf('.');
    const extension = dot < 0 ? '' : name.slice(dot + 1).toLowerCase();
    const mediaType = Object.hasOwn(PUBLISHABLE_TYPES, extension)
        ? PUBLISHABLE_TYPES[extension]
        : undefined;
    if (mediaType === undefined) {
        throw new WorkspaceError(
            WorkspaceErrorCode.UnsupportedKind,
            `Этот тип файла публиковать нельзя. Допустимые типы: ${Object.keys(PUBLISHABLE_TYPES).join(', ')}`,
        );
    }
    return mediaType;
}

function officeKindOf(name: string): 'xlsx' | 'docx' | null {
    const extension = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
    return extension === 'xlsx' || extension === 'docx' ? extension : null;
}

function withWarnings(ref: AttachmentRef, warnings: string[]): PublishedFile {
    return warnings.length === 0 ? ref : Object.assign({}, ref, { warnings });
}

function rejection(problems: OoxmlProblem[]): WorkspaceError {
    const formulas = problems.find((p) => p.kind === 'uncalculated-formulas');
    const structural = problems.filter((p) => p.kind !== 'uncalculated-formulas');
    if (structural.length > 0) {
        const text = structural.map((p) => p.detail).join('; ');
        return new WorkspaceError(WorkspaceErrorCode.Corrupted, `файл повреждён: ${text}`);
    }
    return new WorkspaceError(
        WorkspaceErrorCode.InvalidSpec,
        `пересчитайте формулы перед публикацией (xlsx_recalc): ${formulas?.detail ?? ''}`,
    );
}

function formulaWarnings(report: RecalcReport | null): string[] {
    if (report === null || report.totalErrors === 0) return [];
    const parts = Object.entries(report.errors).map(([type, found]) => {
        const sample = found.locations.slice(0, MAX_WARNING_LOCATIONS).join(', ');
        return `${type} (${String(found.count)}): ${sample}`;
    });
    return [`в книге осталось ${String(report.totalErrors)} ошибок формул: ${parts.join('; ')}`];
}
