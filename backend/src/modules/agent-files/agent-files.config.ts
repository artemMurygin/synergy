import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ConfigService } from '@nestjs/config';
import type { Env } from '../../shared/config/env.schema';
import type { ChatModelSetting } from '../../shared/llm';
import { WorkspaceLimits } from './domain/workspace-limits';
import { TASKS_AGENT_CONFIG } from '../tasks/tasks.config';
import { configProfile } from '../../shared/config/config-profile';
import { defineModuleConfig } from '../../shared/config/define-module-config';
import { ScriptExecutionLimits } from './domain/script-execution-limits';
import { DocumentSkills } from './interface/agent/document-skills';

const BYTES_IN_MB = 1024 * 1024;

/** Отдельный подкаталог по умолчанию: подметание при старте не должно затрагивать остальной /tmp. */
export const DEFAULT_WORKSPACE_DIR_NAME = 'synergy-agent-workspaces';

/** Модель специалиста по файлам: та же, что у агента задач. */
export const FILES_AGENT_CONFIG: { readonly model: ChatModelSetting } = {
    model: TASKS_AGENT_CONFIG.model,
};

/** Модель специалиста по презентациям. */
export const PRESENTATIONS_AGENT_CONFIG: { readonly model: ChatModelSetting } = {
    model: { name: 'anthropic/claude-sonnet-5.5', provider: 'openrouter' },
};

/** Папка временных файлов рендера LibreOffice: отдельно от рабочих папок запусков. */
export const RENDER_DIR_NAME = 'synergy-agent-render';

/** Имя исполняемого файла LibreOffice по умолчанию (из PATH). */
export const DEFAULT_LIBREOFFICE_PATH = 'soffice';

/** Запуск скриптов агента; `enabled: false` — нет `run_script` и `/scripts`, создание документов недоступно. */
const SCRIPT_EXECUTION = {
    enabled: true,
    timeoutSec: 60,
    timeoutMaxSec: 180,
    memoryMb: 512,
    outputMaxChars: 20_000,
    maxConcurrent: 2,
    queueWaitSec: 30,
} as const;

/**
 * Настройки модуля. В env остаётся только `AGENT_WORKSPACE_ROOT` (путь развёртывания).
 * Профильных различий нет.
 */
export const AGENT_FILES_CONFIG = defineModuleConfig({
    base: {
        /** null — модель не выбрана, `view_image` не регистрируется. */
        visionModel: {
            name: 'anthropic/claude-haiku-5.5',
            provider: 'openrouter',
        },
        /** Максимальная сторона изображения для vision, px. */
        visionMaxSidePx: 2000,
        /** Лимит размера рабочей папки запуска, МБ. */
        workspaceMaxMb: 100,
        /** Лимит числа файлов в рабочей папке запуска. */
        workspaceMaxFiles: 20,
        /** Модель визуальной оценки офисных файлов. */
        reviewModel: {
            name: 'anthropic/claude-sonnet-5.5',
            provider: 'openrouter',
        },
        /** Сколько страниц/слайдов оценивается визуально за одну проверку. */
        reviewMaxPages: 12,
        /** Сколько проверок (кругов) допускается на файл за запуск. */
        reviewMaxRounds: 3,
        /** Длинная сторона изображения страницы для оценки, px. */
        reviewImageMaxSidePx: 1600,
        /** Сколько конвертаций LibreOffice идут одновременно. */
        renderMaxConcurrent: 2,
        /** Общий срок одной конвертации с ожиданием слота, мс. */
        renderTimeoutMs: 60_000,
        /** Лимит текста в одном ответе `pptx_read`. */
        presentationReadMaxChars: 20_000,
        /** Итог оценки оформления ниже порога: статус «есть замечания по оформлению». */
        reviewDesignMinScore: 4,
        /** Критерии оценки оформления; текст читается один раз при старте. */
        designRubricPath: DocumentSkills.RUBRIC_FILE,
        /** Каталог бренда (`brand.json`, ресурсы, шрифты); проверяется при старте. */
        brandRoot: join(process.cwd(), 'brand'),
    },
    development: { scriptExecution: SCRIPT_EXECUTION },
    production: { scriptExecution: SCRIPT_EXECUTION },
});

/** Лимит токенов ответа vision-модели. */
export const VISION_MAX_TOKENS = 1500;

export interface AgentFilesSettings {
    readonly workspaceRoot: string;
    readonly limits: WorkspaceLimits;
    /** null — модель не выбрана, `view_image` не регистрируется. */
    readonly visionModel: ChatModelSetting | null;
    readonly visionMaxSidePx: number;
    readonly presentationReadMaxChars: number;
    readonly scriptExecution: { readonly enabled: boolean; readonly limits: ScriptExecutionLimits };
    readonly reviewDesignMinScore: number;
    /** Путь к `design-rubric.md`. */
    readonly designRubricPath: string;
    /** Каталог бренда. */
    readonly brandRoot: string;
    /** Модель визуальной оценки файлов. */
    readonly reviewModel: ChatModelSetting;
    readonly reviewMaxPages: number;
    readonly reviewMaxRounds: number;
    readonly reviewImageMaxSidePx: number;
    /** `LIBREOFFICE_PATH` или `soffice` из PATH. */
    readonly libreOfficePath: string;
    readonly renderMaxConcurrent: number;
    readonly renderTimeoutMs: number;
    /** Папка временных файлов рендера. */
    readonly renderWorkDir: string;
}

/** Настройки модуля: значения из `AGENT_FILES_CONFIG`, корень папок запусков из env. */
export function resolveAgentFilesSettings(config: ConfigService<Env, true>): AgentFilesSettings {
    const base = AGENT_FILES_CONFIG.base;
    const { enabled, ...limits } = AGENT_FILES_CONFIG.forProfile(
        configProfile(config),
    ).scriptExecution;
    const { visionModel, visionMaxSidePx, workspaceMaxMb, workspaceMaxFiles } = base;
    const root: string | undefined = config.get('AGENT_WORKSPACE_ROOT', { infer: true });
    const libreOffice: string | undefined = config.get('LIBREOFFICE_PATH', { infer: true });
    return {
        workspaceRoot: root ?? join(tmpdir(), DEFAULT_WORKSPACE_DIR_NAME),
        limits: WorkspaceLimits.of({
            maxFiles: workspaceMaxFiles,
            maxBytes: workspaceMaxMb * BYTES_IN_MB,
        }),
        visionModel,
        visionMaxSidePx,
        presentationReadMaxChars: base.presentationReadMaxChars,
        scriptExecution: { enabled, limits: ScriptExecutionLimits.of(limits) },
        reviewDesignMinScore: base.reviewDesignMinScore,
        designRubricPath: base.designRubricPath,
        brandRoot: base.brandRoot,
        reviewModel: base.reviewModel,
        reviewMaxPages: base.reviewMaxPages,
        reviewMaxRounds: base.reviewMaxRounds,
        reviewImageMaxSidePx: base.reviewImageMaxSidePx,
        libreOfficePath: libreOffice ?? DEFAULT_LIBREOFFICE_PATH,
        renderMaxConcurrent: base.renderMaxConcurrent,
        renderTimeoutMs: base.renderTimeoutMs,
        renderWorkDir: join(tmpdir(), RENDER_DIR_NAME),
    };
}
