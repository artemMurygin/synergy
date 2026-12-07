import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { copyFile, lstat, mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { WorkspaceError, WorkspaceErrorCode } from '../domain/errors';
import {
    ScriptRunnerPort,
    type ScriptRunInput,
    type ScriptRunOutput,
} from '../domain/ports/script-runner.port';
import type { ScriptLanguage } from '../domain/script-request';
import { MARKER_NAME, WORKSPACE_ID } from './disk-workspace-storage';
import { buildSandboxCommand } from './sandbox-command';
import type { SoftLimiter } from './sandbox-probe';

export interface ProcessScriptRunnerOptions {
    /** Корень папок запусков: рабочая папка — `<root>/<workspaceId>`. */
    root: string;
    pythonBin: string;
    nodeBin?: string;
    nodeModulesDir: string;
    softLimiter?: SoftLimiter;
}

const SCRIPT_EXTENSION: Record<ScriptLanguage, string> = { python: 'py', node: 'js' };

/**
 * Запуск скрипта дочерним процессом: код пишется во временный файл в `execDir`, команда
 * строится `buildSandboxCommand`, процесс стартует в своей группе (`detached`), чтобы по
 * таймауту убить и потомков. Ненулевой код — результат, а не ошибка.
 */
export class ProcessScriptRunner extends ScriptRunnerPort {
    constructor(private readonly options: ProcessScriptRunnerOptions) {
        super();
    }

    async run(input: ScriptRunInput): Promise<ScriptRunOutput> {
        const { request, limits, execDir, mode } = input;
        if (!WORKSPACE_ID.test(input.workspaceId)) {
            throw new WorkspaceError(WorkspaceErrorCode.PathOutside, 'путь вне рабочей папки');
        }
        const workDir = join(this.options.root, input.workspaceId);
        // Папка создаётся лениво при первой записи файла; скрипту она нужна до неё (cwd, bind /work).
        await mkdir(workDir, { recursive: true });
        await restoreMarker(workDir);
        await mkdir(execDir, { recursive: true });
        const scriptPath = join(
            execDir,
            `script-${randomUUID()}.${SCRIPT_EXTENSION[request.language]}`,
        );
        if (request.code !== null) {
            await writeFile(scriptPath, request.code, { flag: 'wx' });
        } else if (request.file !== null) {
            const source = join(workDir, request.file.value);
            const info = await lstat(source).catch(() => null);
            if (info === null) {
                throw new WorkspaceError(
                    WorkspaceErrorCode.NotFound,
                    `Файл «${request.file.value}» не найден в рабочей папке`,
                );
            }
            if (!info.isFile()) {
                throw new WorkspaceError(WorkspaceErrorCode.PathOutside, 'путь вне рабочей папки');
            }
            await copyFile(source, scriptPath);
        }
        const { command, args, env } = buildSandboxCommand(mode, {
            workDir,
            execDir,
            interpreter:
                request.language === 'python'
                    ? this.options.pythonBin
                    : (this.options.nodeBin ?? process.execPath),
            scriptPath,
            limits,
            nodeModulesDir: this.options.nodeModulesDir,
            ...(this.options.softLimiter === undefined
                ? {}
                : { softLimiter: this.options.softLimiter }),
        });
        try {
            return await execute(
                command,
                args,
                env,
                workDir,
                request.timeoutSec * 1000,
                limits.outputMaxChars,
            );
        } finally {
            // Скрипт мог удалить маркер: без него подметание не уберёт каталог после сбоя пода.
            await restoreMarker(workDir).catch(() => undefined);
        }
    }
}

/** Скрипт мог подменить маркер каталогом или ссылкой: такую запись снимок не видит, поэтому она заменяется файлом. */
async function restoreMarker(workDir: string): Promise<void> {
    const marker = join(workDir, MARKER_NAME);
    const info = await lstat(marker).catch(() => null);
    if (info?.isFile() === true) return;
    if (info !== null) await rm(marker, { recursive: true, force: true });
    await writeFile(marker, '', { flag: 'wx' });
}

/** Голова и хвост объединённого вывода; середина отбрасывается, но считается. */
class OutputBuffer {
    private head = '';
    private tail = '';
    private discarded = 0;

    constructor(private readonly capacity: number) {}

    push(chunk: string): void {
        let rest = chunk;
        if (this.head.length < this.capacity) {
            const room = this.capacity - this.head.length;
            this.head += rest.slice(0, room);
            rest = rest.slice(room);
        }
        if (rest.length === 0) return;
        const combined = this.tail + rest;
        if (combined.length > this.capacity) {
            this.discarded += combined.length - this.capacity;
            this.tail = combined.slice(combined.length - this.capacity);
        } else {
            this.tail = combined;
        }
    }

    get text(): string {
        return this.head + this.tail;
    }

    get truncatedChars(): number {
        return this.discarded;
    }
}

function killGroup(pid: number | undefined): void {
    if (pid === undefined) return;
    try {
        process.kill(-pid, 'SIGKILL');
    } catch {
        // группы уже нет
    }
}

function execute(
    command: string,
    args: string[],
    env: Record<string, string>,
    cwd: string,
    timeoutMs: number,
    outputMaxChars: number,
): Promise<ScriptRunOutput> {
    return new Promise((resolve, reject) => {
        const startedAt = Date.now();
        const output = new OutputBuffer(outputMaxChars);
        let timedOut = false;
        let exitCode: number | null = null;
        const child = spawn(command, args, {
            cwd,
            env,
            detached: true,
            stdio: ['ignore', 'pipe', 'pipe'],
        });
        const timer = setTimeout(() => {
            timedOut = true;
            killGroup(child.pid);
        }, timeoutMs);
        for (const stream of [child.stdout, child.stderr]) {
            stream.setEncoding('utf8');
            stream.on('data', (chunk: string) => {
                output.push(chunk);
            });
        }
        child.on('error', (error) => {
            clearTimeout(timer);
            killGroup(child.pid);
            reject(error);
        });
        // Процесс вышел: оставшихся потомков убиваем, иначе их открытые каналы задержат 'close'.
        child.on('exit', (code) => {
            exitCode = timedOut ? null : code;
            killGroup(child.pid);
        });
        child.on('close', () => {
            clearTimeout(timer);
            resolve({
                exitCode,
                stdoutStderr: output.text,
                truncatedChars: output.truncatedChars,
                timedOut,
                durationMs: Date.now() - startedAt,
            });
        });
    });
}
