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
import { InternalError } from '../../../../shared/errors';

export const PORTAL_AGENT_SKILLS_DIR = join(__dirname, 'skills');

export const PORTAL_AGENT_REQUIRED_SKILLS: readonly string[] = [
    'catalog-changes',
    'request-submission',
];

export function assertPortalSkillsPresent(skillsDir: string): void {
    const missing = PORTAL_AGENT_REQUIRED_SKILLS.filter(
        (name) => !existsSync(join(skillsDir, name, 'SKILL.md')),
    );
    if (missing.length > 0) {
        throw new InternalError(
            `Portal agent skills are missing in ${skillsDir}: ${missing.join(', ')}`,
        );
    }
}

const READ_ONLY = 'Скиллы доступны только для чтения.';

class ReadOnlySkillsBackend extends FilesystemBackend {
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

export function createPortalSkillsMiddleware(skillsDir: string): AgentMiddleware[] {
    const backend = new ReadOnlySkillsBackend(skillsDir);
    return [
        createFilesystemMiddleware({
            backend,
            tools: ['read_file'],
            toolTokenLimitBeforeEvict: null,
            humanMessageTokenLimitBeforeEvict: null,
            permissions: [{ operations: ['write'], paths: ['/**'], mode: 'deny' }],
        }),
        createSkillsMiddleware({ backend, sources: ['/'] }),
    ];
}
