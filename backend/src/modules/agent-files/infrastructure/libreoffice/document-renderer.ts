import { randomUUID } from 'node:crypto';
import { spawn as nodeSpawn } from 'node:child_process';
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
    DocumentRendererPort,
    RenderTimeoutError,
    RenderUnavailableError,
    type RenderedDocument,
} from '../../domain/ports/document-renderer.port';
import type { OfficeFileKind } from '../../domain/verification/office-file-kind';
import { type RenderSemaphore } from './render-semaphore';

const PROFILE_TEMPLATE = join(__dirname, 'registrymodifications.xcu');

/** Минимум дочернего процесса, нужный адаптеру: подменяется в юнит-тесте. */
export interface RenderChildProcess {
    pid?: number;
    once(event: 'close', listener: (code: number | null) => void): unknown;
    once(event: 'error', listener: (error: Error) => void): unknown;
}

export type SpawnRender = (
    command: string,
    args: string[],
    options: { detached: boolean; stdio: 'ignore' },
) => RenderChildProcess;

export interface DocumentRendererOptions {
    /** Путь к `soffice` (`LIBREOFFICE_PATH`) или имя из PATH. */
    executable: string;
    semaphore: RenderSemaphore;
    /** Общий срок рендера с учётом ожидания слота, мс. */
    timeoutMs: number;
    spawn?: SpawnRender;
    killProcessGroup?: (pid: number) => void;
}

const defaultSpawn: SpawnRender = (command, args, options) => nodeSpawn(command, args, options);

const defaultKill = (pid: number): void => {
    process.kill(-pid, 'SIGKILL');
};

/** Рендер офисных файлов в PDF через LibreOffice; каждая конвертация со своим профилем. */
export class DocumentRenderer extends DocumentRendererPort {
    private readonly spawn: SpawnRender;
    private readonly killProcessGroup: (pid: number) => void;

    constructor(private readonly options: DocumentRendererOptions) {
        super();
        this.spawn = options.spawn ?? defaultSpawn;
        this.killProcessGroup = options.killProcessGroup ?? defaultKill;
    }

    async render(input: {
        file: Buffer;
        fileName: string;
        kind: OfficeFileKind;
        workDir: string;
    }): Promise<RenderedDocument> {
        const deadlineAt = Date.now() + this.options.timeoutMs;
        const release = await this.options.semaphore.acquire(deadlineAt);
        const id = randomUUID();
        const profileDir = join(input.workDir, `.lo-profile-${id}`);
        const tmpDir = join(input.workDir, `.lo-work-${id}`);
        try {
            await mkdir(join(profileDir, 'user'), { recursive: true });
            await copyFile(PROFILE_TEMPLATE, join(profileDir, 'user', 'registrymodifications.xcu'));
            const inDir = join(tmpDir, 'in');
            const outDir = join(tmpDir, 'out');
            await mkdir(inDir, { recursive: true });
            await mkdir(outDir, { recursive: true });
            const ext = extname(input.fileName).toLowerCase() || '.bin';
            const inputPath = join(inDir, `input${ext}`);
            await writeFile(inputPath, input.file);

            const convert = async (format: 'pdf' | 'xlsx'): Promise<Buffer> => {
                await this.run(
                    [
                        `-env:UserInstallation=${pathToFileURL(profileDir).href}`,
                        '--headless',
                        '--norestore',
                        '--convert-to',
                        format,
                        '--outdir',
                        outDir,
                        inputPath,
                    ],
                    deadlineAt,
                );
                try {
                    return await readFile(join(outDir, `input.${format}`));
                } catch {
                    throw new RenderUnavailableError(
                        `LibreOffice не создал файл ${format} при конвертации`,
                    );
                }
            };

            const pdf = await convert('pdf');
            if (input.kind !== 'spreadsheet') return { pdf };
            return { pdf, recalculatedXlsx: await convert('xlsx') };
        } finally {
            release();
            await rm(profileDir, { recursive: true, force: true });
            await rm(tmpDir, { recursive: true, force: true });
        }
    }

    private run(args: string[], deadlineAt: number): Promise<void> {
        return new Promise<void>((resolve, reject) => {
            const remaining = deadlineAt - Date.now();
            if (remaining <= 0) {
                reject(new RenderTimeoutError('Рендер превысил допустимое время'));
                return;
            }
            let settled = false;
            const settle = (fn: () => void): void => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                fn();
            };
            const child = this.spawn(this.options.executable, args, {
                detached: true,
                stdio: 'ignore',
            });
            const timer = setTimeout(() => {
                settle(() => {
                    if (child.pid !== undefined) {
                        try {
                            this.killProcessGroup(child.pid);
                        } catch {
                            // процесс уже завершился
                        }
                    }
                    reject(new RenderTimeoutError('Рендер превысил допустимое время'));
                });
            }, remaining);
            child.once('error', (error) => {
                settle(() => {
                    reject(
                        new RenderUnavailableError(
                            `LibreOffice не запустился: ${error.message}`,
                            error,
                        ),
                    );
                });
            });
            child.once('close', (code) => {
                settle(() => {
                    if (code === 0) resolve();
                    else {
                        reject(
                            new RenderUnavailableError(
                                `LibreOffice завершился с кодом ${String(code)}`,
                            ),
                        );
                    }
                });
            });
        });
    }
}
