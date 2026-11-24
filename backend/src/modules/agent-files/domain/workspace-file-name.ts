import { WorkspaceError, WorkspaceErrorCode } from './errors';

export const MAX_WORKSPACE_FILE_NAME_LENGTH = 120;

// eslint-disable-next-line no-control-regex
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/g;
const PATH_SEPARATORS = /[\\/]/;
const LEADING_DOTS = /^\.+/;

/**
 * Имя файла в рабочей папке запуска: плоская структура, не длиннее 120 символов. Путь (разделители,
 * `..`) отклоняется ошибкой «путь вне рабочей папки»; ведущие точки и управляющие символы срезаются.
 * Имя от модели недоверенно.
 */
export class WorkspaceFileName {
    private constructor(readonly value: string) {
        Object.freeze(this);
    }

    static of(raw: string): WorkspaceFileName {
        const withoutControls = raw.replace(CONTROL_CHARACTERS, '');
        const segments = withoutControls
            .split(PATH_SEPARATORS)
            .filter((segment, index) => !(index === 0 && segment === '.'));
        // Плоская структура: любой путь (разделитель, `..`, абсолютный) — выход за пределы папки.
        if (segments.length > 1 || segments[0] === '..') {
            throw new WorkspaceError(WorkspaceErrorCode.PathOutside, 'путь вне рабочей папки');
        }
        const value = (segments[0] ?? '').replace(LEADING_DOTS, '').trim();
        if (value.length === 0) {
            throw new WorkspaceError(
                WorkspaceErrorCode.InvalidName,
                'Недопустимое имя файла: после очистки имя пустое',
            );
        }
        return new WorkspaceFileName(cut(value, MAX_WORKSPACE_FILE_NAME_LENGTH));
    }

    /**
     * Имя из доверенного источника (имя сохранённого файла пользователя): путь срезается до
     * последнего сегмента, а не отклоняется. Для имён от модели — `of`.
     */
    static sanitize(raw: string): WorkspaceFileName {
        const segments = raw.split(PATH_SEPARATORS);
        return WorkspaceFileName.of(segments[segments.length - 1] ?? '');
    }

    /** `a.xlsx` + 2 -> `a (2).xlsx`; для разрешения коллизий имён. */
    withSuffix(n: number): WorkspaceFileName {
        const suffix = ` (${String(n)})`;
        const { stem, extension } = split(this.value);
        const room = MAX_WORKSPACE_FILE_NAME_LENGTH - suffix.length - extension.length;
        return new WorkspaceFileName(`${stem.slice(0, Math.max(room, 1))}${suffix}${extension}`);
    }

    equals(other: WorkspaceFileName): boolean {
        return this.value === other.value;
    }
}

function split(name: string): { stem: string; extension: string } {
    const dot = name.lastIndexOf('.');
    if (dot <= 0) return { stem: name, extension: '' };
    return { stem: name.slice(0, dot), extension: name.slice(dot) };
}

function cut(name: string, max: number): string {
    if (name.length <= max) return name;
    const { extension } = split(name);
    if (extension.length === 0 || extension.length >= max) return name.slice(0, max);
    return name.slice(0, max - extension.length) + extension;
}
