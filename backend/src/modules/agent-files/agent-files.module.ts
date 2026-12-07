import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PinoLogger } from 'nestjs-pino';
import type { Env } from '../../shared/config/env.schema';
import { FILES_AGENT_CAPABILITY } from '../../shared/agent-capability';
import { createChatModel, type ChatModelSetting } from '../../shared/llm';
import { FilesModule } from '../files/files.module';
import {
    FILES_AGENT_CONFIG,
    VISION_MAX_TOKENS,
    resolveAgentFilesSettings,
    type AgentFilesSettings,
} from './agent-files.config';
import { ConvertFileUseCase } from './application/convert-file.use-case';
import { DocxUseCases } from './application/docx.use-cases';
import { ImportFileUseCase } from './application/import-file.use-case';
import { PreviewFileUseCase } from './application/preview-file.use-case';
import { PublishFileUseCase } from './application/publish-file.use-case';
import { PublishedFileRegistries } from './application/published-file-registry';
import { RecalcRegistries } from './application/recalc-registries';
import { RecalcXlsxUseCase } from './application/recalc-xlsx.use-case';
import { RunScriptUseCase } from './application/run-script.use-case';
import { ViewImageUseCase } from './application/view-image.use-case';
import { WorkspaceFactory } from './application/workspace-factory';
import { WorkspaceFilesUseCases } from './application/workspace-files.use-cases';
import { XlsxUseCases } from './application/xlsx.use-cases';
import { ExecutionSlots } from './domain/execution-slots';
import type { OoxmlProblem } from './domain/ooxml-problem';
import { ImageResizerPort } from './domain/ports/image-resizer.port';
import { OfficeEnginePort } from './domain/ports/office-engine.port';
import { OoxmlValidatorPort } from './domain/ports/ooxml-validator.port';
import { ScriptRunnerPort } from './domain/ports/script-runner.port';
import { SpreadsheetPort } from './domain/ports/spreadsheet.port';
import { UserFilesPort } from './domain/ports/user-files.port';
import { VisionPort } from './domain/ports/vision.port';
import { WordDocumentPort } from './domain/ports/word-document.port';
import { WorkspaceInspectorPort } from './domain/ports/workspace-inspector.port';
import { WorkspaceStoragePort } from './domain/ports/workspace-storage.port';
import { WorkspaceLimits } from './domain/workspace-limits';
import { DiskWorkspaceInspector } from './infrastructure/disk-workspace-inspector';
import { DiskWorkspaceStorage } from './infrastructure/disk-workspace-storage';
import { DocxWordDocument } from './infrastructure/docx-word-document';
import { ExcelJsSpreadsheet } from './infrastructure/exceljs-spreadsheet';
import { LibreOfficeEngine } from './infrastructure/libreoffice-engine';
import { OoxmlPackageValidator } from './infrastructure/ooxml-package-validator';
import { OpenAiVision, type VisionChatModel } from './infrastructure/openai-vision';
import { PopplerRenderer } from './infrastructure/poppler-renderer';
import { ProcessScriptRunner } from './infrastructure/process-script-runner';
import {
    NO_SANDBOX_CAPABILITIES,
    SandboxProbe,
    defaultCommandRunner,
    type SandboxCapabilities,
} from './infrastructure/sandbox-probe';
import { SharpImageResizer } from './infrastructure/sharp-image-resizer';
import { UserFilesAdapter } from './infrastructure/user-files.adapter';
import type { FileToolsDeps } from './interface/agent/file-tools';
import { FilesAgentCapability } from './interface/agent/files-agent.capability';
import { resolveToolAvailability } from './interface/agent/tool-availability';

/** Vision-модель с ограничением токенов ответа на уровне самой модели. */
function visionChatModel(
    config: ConfigService<Env, true>,
    setting: ChatModelSetting,
): VisionChatModel {
    const model = createChatModel(config, setting);
    model.maxTokens = VISION_MAX_TOKENS;
    return { invoke: (messages) => model.invoke(messages) };
}

const SETTINGS = Symbol('AGENT_FILES_SETTINGS');
/** Итог пробы окружения (`SandboxProbe.detect()`), один на процесс; в тестах подменяется. */
export const SANDBOX_CAPABILITIES = Symbol('AGENT_FILES_SANDBOX_CAPABILITIES');
/** null, если vision-модель не выбрана. */
const VISION_USE_CASE = Symbol('AGENT_FILES_VISION_USE_CASE');

/** Без office-движка непросчитанные формулы при публикации не проверяются. */
class StructuralOnlyValidator extends OoxmlValidatorPort {
    constructor(private readonly inner: OoxmlValidatorPort) {
        super();
    }

    async validate(
        data: Buffer,
        kind: 'xlsx' | 'docx',
        ignoreCells?: string[],
    ): Promise<OoxmlProblem[]> {
        const problems = await this.inner.validate(data, kind, ignoreCells);
        return problems.filter((p) => p.kind !== 'uncalculated-formulas');
    }
}

/** Специалист по файлам: рабочая папка запуска, изображения, xlsx, docx; возможность под FILES_AGENT_CAPABILITY. */
@Module({
    imports: [FilesModule],
    providers: [
        {
            provide: SETTINGS,
            inject: [ConfigService],
            useFactory: (config: ConfigService<Env, true>): AgentFilesSettings =>
                resolveAgentFilesSettings(config),
        },
        {
            provide: WorkspaceLimits,
            inject: [SETTINGS],
            useFactory: (settings: AgentFilesSettings): WorkspaceLimits => settings.limits,
        },
        {
            provide: WorkspaceStoragePort,
            inject: [SETTINGS, PinoLogger],
            useFactory: (settings: AgentFilesSettings, logger: PinoLogger): DiskWorkspaceStorage =>
                new DiskWorkspaceStorage(settings.workspaceRoot, logger),
        },
        {
            provide: UserFilesPort,
            useClass: UserFilesAdapter,
        },
        { provide: ImageResizerPort, useClass: SharpImageResizer },
        { provide: SpreadsheetPort, useClass: ExcelJsSpreadsheet },
        { provide: WordDocumentPort, useClass: DocxWordDocument },
        {
            provide: VisionPort,
            inject: [ConfigService, SETTINGS, PinoLogger],
            useFactory: (
                config: ConfigService<Env, true>,
                settings: AgentFilesSettings,
                logger: PinoLogger,
            ): OpenAiVision | null =>
                settings.visionModel === null
                    ? null
                    : new OpenAiVision(
                          visionChatModel(config, settings.visionModel),
                          VISION_MAX_TOKENS,
                          logger,
                      ),
        },
        {
            provide: SANDBOX_CAPABILITIES,
            inject: [SETTINGS, PinoLogger],
            useFactory: async (
                settings: AgentFilesSettings,
                logger: PinoLogger,
            ): Promise<SandboxCapabilities> => {
                if (!settings.sandbox.enabled && !settings.office.enabled) {
                    return NO_SANDBOX_CAPABILITIES;
                }
                const caps = await new SandboxProbe(defaultCommandRunner, {
                    pythonBin: settings.sandbox.pythonBin,
                    nodeBin: process.execPath,
                    nodeModulesDir: settings.sandbox.nodeModulesDir,
                }).detect();
                logger.info({ ...caps, isolation: settings.sandbox.isolation }, 'Sandbox probed');
                if (
                    settings.sandbox.enabled &&
                    settings.sandbox.isolation === 'strict' &&
                    !caps.strictAvailable
                ) {
                    logger.warn(
                        { isolation: 'strict' },
                        'Strict isolation (bwrap) is unavailable: run_script is disabled',
                    );
                }
                return caps;
            },
        },
        {
            provide: ExecutionSlots,
            inject: [SETTINGS],
            useFactory: (settings: AgentFilesSettings): ExecutionSlots =>
                new ExecutionSlots(settings.sandbox.maxConcurrent),
        },
        RecalcRegistries,
        {
            provide: WorkspaceInspectorPort,
            inject: [SETTINGS],
            useFactory: (settings: AgentFilesSettings): DiskWorkspaceInspector =>
                new DiskWorkspaceInspector(settings.workspaceRoot),
        },
        {
            provide: ScriptRunnerPort,
            inject: [SETTINGS, SANDBOX_CAPABILITIES],
            useFactory: (
                settings: AgentFilesSettings,
                caps: SandboxCapabilities,
            ): ProcessScriptRunner =>
                new ProcessScriptRunner({
                    root: settings.workspaceRoot,
                    pythonBin: caps.pythonPath ?? settings.sandbox.pythonBin,
                    nodeModulesDir: settings.sandbox.nodeModulesDir,
                    ...(caps.softLimiter === null ? {} : { softLimiter: caps.softLimiter }),
                }),
        },
        {
            provide: OfficeEnginePort,
            inject: [SETTINGS, SANDBOX_CAPABILITIES, WorkspaceStoragePort, WorkspaceInspectorPort],
            useFactory: (
                settings: AgentFilesSettings,
                caps: SandboxCapabilities,
                storage: WorkspaceStoragePort,
                inspector: WorkspaceInspectorPort,
            ): LibreOfficeEngine =>
                new LibreOfficeEngine(
                    storage,
                    inspector,
                    new PopplerRenderer({ PATH: process.env.PATH ?? '', LANG: 'C.UTF-8' }),
                    {
                        convertTimeoutMs: settings.office.convertTimeoutSec * 1000,
                        renderTimeoutMs: settings.office.renderTimeoutSec * 1000,
                        renderDpi: settings.office.renderDpi,
                        recalcMaxLocations: settings.office.recalcMaxLocations,
                        ...(settings.sandbox.isolation === 'strict' &&
                        caps.strictAvailable &&
                        caps.procMountAvailable
                            ? { bwrap: 'bwrap' }
                            : {}),
                    },
                ),
        },
        {
            provide: OoxmlValidatorPort,
            inject: [SETTINGS, SANDBOX_CAPABILITIES],
            useFactory: (
                settings: AgentFilesSettings,
                caps: SandboxCapabilities,
            ): OoxmlValidatorPort =>
                // Проверка «формула без значения» требует xlsx_recalc: без LibreOffice его нет.
                settings.office.enabled && caps.officeAvailable
                    ? new OoxmlPackageValidator()
                    : new StructuralOnlyValidator(new OoxmlPackageValidator()),
        },
        PublishedFileRegistries,
        WorkspaceFactory,
        ImportFileUseCase,
        WorkspaceFilesUseCases,
        XlsxUseCases,
        DocxUseCases,
        PublishFileUseCase,
        {
            provide: VISION_USE_CASE,
            inject: [UserFilesPort, ImageResizerPort, VisionPort, SETTINGS, PinoLogger],
            useFactory: (
                files: UserFilesPort,
                resizer: ImageResizerPort,
                vision: VisionPort | null,
                settings: AgentFilesSettings,
                logger: PinoLogger,
            ): ViewImageUseCase | null =>
                vision === null
                    ? null
                    : new ViewImageUseCase(
                          files,
                          resizer,
                          vision,
                          settings.visionMaxSidePx,
                          logger,
                      ),
        },
        {
            provide: RunScriptUseCase,
            inject: [
                WorkspaceFactory,
                ExecutionSlots,
                WorkspaceInspectorPort,
                ScriptRunnerPort,
                SETTINGS,
                PinoLogger,
            ],
            useFactory: (
                factory: WorkspaceFactory,
                slots: ExecutionSlots,
                inspector: WorkspaceInspectorPort,
                runner: ScriptRunnerPort,
                settings: AgentFilesSettings,
                logger: PinoLogger,
            ): RunScriptUseCase =>
                new RunScriptUseCase(
                    factory,
                    slots,
                    inspector,
                    runner,
                    settings.sandbox.limits,
                    settings.sandbox.isolation,
                    settings.sandbox.queueWaitSec,
                    logger,
                ),
        },
        {
            provide: RecalcXlsxUseCase,
            inject: [
                WorkspaceFactory,
                WorkspaceStoragePort,
                OfficeEnginePort,
                ExecutionSlots,
                RecalcRegistries,
                SETTINGS,
            ],
            useFactory: (
                factory: WorkspaceFactory,
                storage: WorkspaceStoragePort,
                engine: OfficeEnginePort,
                slots: ExecutionSlots,
                registries: RecalcRegistries,
                settings: AgentFilesSettings,
            ): RecalcXlsxUseCase =>
                new RecalcXlsxUseCase(
                    factory,
                    storage,
                    engine,
                    slots,
                    registries,
                    settings.sandbox.queueWaitSec,
                ),
        },
        {
            provide: PreviewFileUseCase,
            inject: [
                WorkspaceFactory,
                ExecutionSlots,
                OfficeEnginePort,
                VisionPort,
                SETTINGS,
                PinoLogger,
            ],
            useFactory: (
                factory: WorkspaceFactory,
                slots: ExecutionSlots,
                engine: OfficeEnginePort,
                vision: VisionPort | null,
                settings: AgentFilesSettings,
                logger: PinoLogger,
            ): PreviewFileUseCase =>
                new PreviewFileUseCase(
                    factory,
                    slots,
                    engine,
                    vision,
                    settings.office.previewMaxPages,
                    settings.sandbox.queueWaitSec,
                    logger,
                ),
        },
        {
            provide: ConvertFileUseCase,
            inject: [
                WorkspaceFactory,
                WorkspaceStoragePort,
                OfficeEnginePort,
                ExecutionSlots,
                SETTINGS,
            ],
            useFactory: (
                factory: WorkspaceFactory,
                storage: WorkspaceStoragePort,
                engine: OfficeEnginePort,
                slots: ExecutionSlots,
                settings: AgentFilesSettings,
            ): ConvertFileUseCase =>
                new ConvertFileUseCase(
                    factory,
                    storage,
                    engine,
                    slots,
                    settings.sandbox.queueWaitSec,
                ),
        },
        {
            provide: FILES_AGENT_CAPABILITY,
            inject: [
                ConfigService,
                VISION_USE_CASE,
                ImportFileUseCase,
                WorkspaceFilesUseCases,
                XlsxUseCases,
                DocxUseCases,
                PublishFileUseCase,
                SETTINGS,
                SANDBOX_CAPABILITIES,
                RunScriptUseCase,
                RecalcXlsxUseCase,
                PreviewFileUseCase,
                ConvertFileUseCase,
                PinoLogger,
            ],
            useFactory: (
                config: ConfigService<Env, true>,
                viewImage: ViewImageUseCase | null,
                importFile: ImportFileUseCase,
                files: WorkspaceFilesUseCases,
                xlsx: XlsxUseCases,
                docx: DocxUseCases,
                publish: PublishFileUseCase,
                settings: AgentFilesSettings,
                caps: SandboxCapabilities,
                runScript: RunScriptUseCase,
                recalc: RecalcXlsxUseCase,
                preview: PreviewFileUseCase,
                convert: ConvertFileUseCase,
                logger: PinoLogger,
            ): FilesAgentCapability => {
                const available = resolveToolAvailability(settings, caps);
                const deps: FileToolsDeps = {
                    viewImage,
                    importFile,
                    files,
                    xlsx,
                    docx,
                    publish,
                    script: available.script
                        ? {
                              run: runScript,
                              defaultTimeoutSec: settings.sandbox.limits.timeoutSec,
                              maxTimeoutSec: settings.sandbox.scriptTimeoutMaxSec,
                          }
                        : null,
                    office: available.office ? { recalc, preview, convert } : null,
                };
                return new FilesAgentCapability(
                    deps,
                    createChatModel(config, FILES_AGENT_CONFIG.model),
                    logger,
                );
            },
        },
    ],
    exports: [FILES_AGENT_CAPABILITY],
})
export class AgentFilesModule {}
