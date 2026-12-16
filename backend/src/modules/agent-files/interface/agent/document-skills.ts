import { join } from 'node:path';

export type DocumentSpecialist = 'files' | 'presentations';

const SPECIALIST_REQUIRED: Record<DocumentSpecialist, readonly string[]> = {
    files: ['files/spreadsheet-design', 'files/document-design'],
    presentations: ['presentations/presentation-design'],
};

const BRAND_SOURCE = '/brand';
const BRAND_REQUIRED = 'brand/brand-style';
const SCRIPTS_SOURCE = '/scripts';
const SCRIPTS_REQUIRED = 'scripts/office-scripts';

/**
 * Скиллы специалистов по документам: правила оформления и работа с библиотеками живут только
 * здесь, а не в промптах. Папка лежит рядом с модулем: `src/...` в тестах, `dist/...` в сборке
 * (nest-cli копирует `*.md` как ассеты).
 */
export const DocumentSkills = {
    /** Корень скиллов (виртуальный корень read-only файловой системы агента). */
    ROOT_DIR: join(__dirname, 'skills'),

    /** Файл критериев оценки оформления (не скилл). */
    RUBRIC_FILE: join(__dirname, 'skills', 'design-rubric.md'),

    /** Источники скиллов специалиста; `/brand` — всегда; `/scripts` — только при включённом запуске скриптов. */
    sourcesFor(specialist: DocumentSpecialist, isScriptEnabled: boolean): string[] {
        return [`/${specialist}`, BRAND_SOURCE, ...(isScriptEnabled ? [SCRIPTS_SOURCE] : [])];
    },

    /** Обязательные скиллы (`<источник>/<имя>`) для `assertSkillsPresent`. */
    requiredSkills(isScriptEnabled: boolean): string[] {
        return [
            ...SPECIALIST_REQUIRED.files,
            ...SPECIALIST_REQUIRED.presentations,
            BRAND_REQUIRED,
            ...(isScriptEnabled ? [SCRIPTS_REQUIRED] : []),
        ];
    },
} as const;
