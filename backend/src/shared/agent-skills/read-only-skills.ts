import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { AgentMiddleware } from 'langchain';
import {
    FilesystemBackend,
    createFilesystemMiddleware,
    createSkillsMiddleware,
    type DeleteResult,
    type EditResult,
    type FileUploadResponse,
    type WriteResult,
} from 'deepagents';
import { InternalError } from '../errors';

const READ_ONLY = 'Скиллы доступны только для чтения.';

/**
 * Filesystem backend rooted at the skills folder (virtual paths, no escape above the root)
 * that refuses every write: the agent may only read the skills.
 */
export class ReadOnlyFilesystemBackend extends FilesystemBackend {
    constructor(rootDir: string) {
        super({ rootDir, virtualMode: true });
    }

    override write(_filePath: string, _content: string): Promise<WriteResult> {
        return Promise.resolve({ error: READ_ONLY });
    }

    override edit(
        _filePath: string,
        _oldString: string,
        _newString: string,
        _replaceAll?: boolean,
    ): Promise<EditResult> {
        return Promise.resolve({ error: READ_ONLY });
    }

    override delete(_filePath: string): Promise<DeleteResult> {
        return Promise.resolve({ error: READ_ONLY });
    }

    override uploadFiles(files: [string, Uint8Array][]): Promise<FileUploadResponse[]> {
        return Promise.resolve(files.map(([path]) => ({ path, error: 'permission_denied' })));
    }
}

export interface ReadOnlySkillsOptions {
    /** Folder the virtual paths are rooted at. */
    rootDir: string;
    /** Skill source folders inside `rootDir` (virtual paths, e.g. `['/files', '/scripts']`). */
    sources: readonly string[];
}

/**
 * Middleware that shows the skills (name, description, path) in the system prompt and lets
 * the model read a `SKILL.md` with `read_file`. The deepagents skills middleware has no tool
 * of its own, so the filesystem middleware is added with `read_file` only; offloading of large
 * messages is off because it would write to the backend.
 */
export function createReadOnlySkillsMiddleware(options: ReadOnlySkillsOptions): AgentMiddleware[] {
    const backend = new ReadOnlyFilesystemBackend(options.rootDir);
    return [
        createFilesystemMiddleware({
            backend,
            tools: ['read_file'],
            toolTokenLimitBeforeEvict: null,
            humanMessageTokenLimitBeforeEvict: null,
            permissions: [{ operations: ['write'], paths: ['/**'], mode: 'deny' }],
        }),
        createSkillsMiddleware({ backend, sources: [...options.sources] }),
    ];
}

/**
 * Fails at startup when a required `SKILL.md` is missing, instead of losing its rules silently.
 * `required` holds `<source>/<name>` paths relative to `rootDir`.
 */
export function assertSkillsPresent(rootDir: string, required: readonly string[]): void {
    const missing = required
        .map((path) => `${path.replace(/^\/+|\/+$/g, '')}/SKILL.md`)
        .filter((file) => !existsSync(join(rootDir, file)));
    if (missing.length > 0) {
        throw new InternalError(`Agent skills are missing in ${rootDir}: ${missing.join(', ')}`);
    }
}
