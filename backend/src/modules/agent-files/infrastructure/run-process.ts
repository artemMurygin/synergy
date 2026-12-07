import { spawn } from 'node:child_process';

const MAX_CAPTURE_BYTES = 4 * 1024 * 1024;

export interface RunProcessOptions {
    timeoutMs: number;
    cwd?: string;
    env?: Readonly<Record<string, string>>;
}

export interface ProcessResult {
    exitCode: number | null;
    stdout: string;
    stderr: string;
    timedOut: boolean;
}

/**
 * Запускает процесс в отдельной группе; по таймауту убивает всю группу (потомки LibreOffice тоже).
 * Вывод обрезается по размеру. Отсутствие бинарника — исключение spawn.
 */
export function runProcess(
    command: string,
    args: readonly string[],
    options: RunProcessOptions,
): Promise<ProcessResult> {
    return new Promise((resolve, reject) => {
        const child = spawn(command, [...args], {
            cwd: options.cwd,
            env: { ...options.env },
            detached: true,
            stdio: ['ignore', 'pipe', 'pipe'],
        });
        let stdout = '';
        let stderr = '';
        let timedOut = false;
        const collect = (current: string, chunk: Buffer): string =>
            current.length >= MAX_CAPTURE_BYTES ? current : current + chunk.toString('utf8');
        child.stdout.on('data', (chunk: Buffer) => {
            stdout = collect(stdout, chunk);
        });
        child.stderr.on('data', (chunk: Buffer) => {
            stderr = collect(stderr, chunk);
        });
        const timer = setTimeout(() => {
            timedOut = true;
            killGroup(child.pid);
        }, options.timeoutMs);
        child.on('error', (error) => {
            clearTimeout(timer);
            reject(error);
        });
        child.on('close', (exitCode) => {
            clearTimeout(timer);
            // Потомки могли пережить основной процесс: добиваем группу.
            if (timedOut) killGroup(child.pid);
            resolve({ exitCode, stdout, stderr, timedOut });
        });
    });
}

function killGroup(pid: number | undefined): void {
    if (pid === undefined) return;
    try {
        process.kill(-pid, 'SIGKILL');
    } catch {
        // группа уже завершилась
    }
}
