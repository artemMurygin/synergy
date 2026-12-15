import { spawn } from 'node:child_process';

export interface RunProcessOptions {
    timeoutMs: number;
    /** Предел символов головы и хвоста вывода (каждого). */
    outputMaxChars: number;
    cwd?: string;
    env?: Readonly<Record<string, string>>;
    /** Прерывание: вся группа процессов убивается, код выхода — `null`. */
    signal?: AbortSignal;
}

export interface ProcessResult {
    exitCode: number | null;
    /** Объединённые stdout и stderr: голова и хвост. */
    output: string;
    /** Сколько символов середины вывода отброшено. */
    discardedChars: number;
    timedOut: boolean;
    durationMs: number;
}

/**
 * Запускает процесс в отдельной группе; по таймауту убивает всю группу (потомки тоже).
 * Окружение — ровно `options.env`. Отсутствие бинарника — исключение spawn.
 */
export function runProcess(
    command: string,
    args: readonly string[],
    options: RunProcessOptions,
): Promise<ProcessResult> {
    return new Promise((resolve, reject) => {
        const startedAt = Date.now();
        const output = new OutputBuffer(options.outputMaxChars);
        let timedOut = false;
        let aborted = false;
        let exitCode: number | null = null;
        const child = spawn(command, [...args], {
            cwd: options.cwd,
            env: { ...options.env },
            detached: true,
            stdio: ['ignore', 'pipe', 'pipe'],
        });
        const timer = setTimeout(() => {
            timedOut = true;
            killGroup(child.pid);
        }, options.timeoutMs);
        const onAbort = (): void => {
            aborted = true;
            killGroup(child.pid);
        };
        if (options.signal?.aborted === true) onAbort();
        else options.signal?.addEventListener('abort', onAbort, { once: true });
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
        // Потомки могли пережить основной процесс: их открытые каналы задержали бы 'close'.
        child.on('exit', (code) => {
            exitCode = timedOut || aborted ? null : code;
            killGroup(child.pid);
        });
        child.on('close', () => {
            clearTimeout(timer);
            options.signal?.removeEventListener('abort', onAbort);
            resolve({
                exitCode,
                output: output.text,
                discardedChars: output.discardedChars,
                timedOut,
                durationMs: Date.now() - startedAt,
            });
        });
    });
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

    get discardedChars(): number {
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
