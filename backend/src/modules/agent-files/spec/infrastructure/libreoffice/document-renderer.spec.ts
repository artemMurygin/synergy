import { EventEmitter } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    RenderTimeoutError,
    RenderUnavailableError,
} from '../../../domain/ports/document-renderer.port';
import {
    DocumentRenderer,
    type RenderChildProcess,
    type SpawnRender,
} from '../../../infrastructure/libreoffice/document-renderer';
import { RenderSemaphore } from '../../../infrastructure/libreoffice/render-semaphore';

interface Call {
    command: string;
    args: string[];
    detached: boolean | undefined;
}

class FakeChild extends EventEmitter implements RenderChildProcess {
    constructor(readonly pid: number) {
        super();
    }
}

function argAfter(args: string[], flag: string): string {
    return args[args.indexOf(flag) + 1];
}

interface RenderInput {
    file: Buffer;
    fileName: string;
    kind: 'spreadsheet' | 'document' | 'presentation';
    workDir: string;
}

describe('DocumentRenderer', () => {
    let workDir: string;
    const calls: Call[] = [];
    const profiles: string[] = [];

    beforeEach(async () => {
        workDir = await mkdtemp(join(tmpdir(), 'renderer-'));
        calls.length = 0;
        profiles.length = 0;
    });
    afterEach(async () => {
        await rm(workDir, { recursive: true, force: true });
    });

    /** Фальшивый soffice: пишет выходной файл нужного формата в --outdir. */
    function okSpawn(opts: { exitCode?: number; skipOutput?: boolean } = {}): SpawnRender {
        return (command, args, options) => {
            calls.push({ command, args, detached: options.detached });
            const profileArg = args.find((a) => a.startsWith('-env:UserInstallation='));
            if (profileArg !== undefined) {
                const dir = profileArg.slice('-env:UserInstallation=file://'.length);
                profiles.push(decodeURIComponent(dir));
                // профиль создаётся с заготовкой настроек до запуска
                expect(
                    existsSync(join(decodeURIComponent(dir), 'user', 'registrymodifications.xcu')),
                ).toBe(true);
            }
            const child = new FakeChild(4242);
            const fmt = argAfter(args, '--convert-to');
            const outdir = argAfter(args, '--outdir');
            const input = args[args.length - 1];
            queueMicrotask(() => {
                void (async () => {
                    if (opts.skipOutput !== true) {
                        await mkdir(outdir, { recursive: true });
                        const base = input
                            .slice(input.lastIndexOf('/') + 1)
                            .replace(/\.[^.]+$/, '');
                        await writeFile(join(outdir, `${base}.${fmt}`), Buffer.from(`out-${fmt}`));
                    }
                    child.emit('close', opts.exitCode ?? 0);
                })();
            });
            return child;
        };
    }

    function make(
        spawn: SpawnRender,
        timeoutMs = 5_000,
        kill = vi.fn(),
    ): { renderer: DocumentRenderer; kill: ReturnType<typeof vi.fn> } {
        const renderer = new DocumentRenderer({
            executable: 'soffice-test',
            semaphore: new RenderSemaphore(2),
            timeoutMs,
            spawn,
            killProcessGroup: kill,
        });
        return { renderer, kill };
    }

    const input = (
        kind: 'spreadsheet' | 'document' | 'presentation',
        fileName: string,
    ): RenderInput => ({
        file: Buffer.from('src'),
        fileName,
        kind,
        workDir,
    });

    it('docx: один запуск с нужными аргументами, detached, профиль и файлы убираются', async () => {
        const { renderer } = make(okSpawn());
        const result = await renderer.render(input('document', 'Отчёт.docx'));
        expect(result.pdf.toString()).toBe('out-pdf');
        expect(result.recalculatedXlsx).toBeUndefined();
        expect(calls).toHaveLength(1);
        const [call] = calls;
        expect(call.command).toBe('soffice-test');
        expect(call.detached).toBe(true);
        expect(call.args).toEqual(
            expect.arrayContaining([
                '--headless',
                '--norestore',
                '--convert-to',
                'pdf',
                '--outdir',
            ]),
        );
        expect(call.args.some((a) => a.startsWith('-env:UserInstallation=file://'))).toBe(true);
        expect(profiles[0]).toContain('.lo-profile-');
        expect(await readdir(workDir)).toEqual([]);
    });

    it('заготовка настроек копируется в профиль (макросы и пересчёт)', async () => {
        let copied = '';
        const inner = okSpawn();
        const { renderer } = make((c, a, o) => {
            const dir = decodeURIComponent(
                (a.find((x) => x.startsWith('-env:')) ?? '').slice(
                    '-env:UserInstallation=file://'.length,
                ),
            );
            copied = readFileSync(join(dir, 'user', 'registrymodifications.xcu'), 'utf8');
            return inner(c, a, o);
        });
        await renderer.render(input('presentation', 'a.pptx'));
        expect(copied).toContain('MacroSecurityLevel');
        expect(copied).toContain('OOXMLRecalcMode');
        expect(copied).toContain(
            'Office.Calc/Content/Update"><prop oor:name="Link" oor:op="fuse"><value>1</value>',
        );
        expect(copied).toContain(
            'Office.Writer/Content/Update"><prop oor:name="Link" oor:op="fuse"><value>0</value>',
        );
        expect(copied).toContain('BlockUntrustedRefererLinks');
    });

    it('xlsx: второй запуск конвертирует в xlsx и возвращает пересчитанную копию', async () => {
        const { renderer } = make(okSpawn());
        const result = await renderer.render(input('spreadsheet', 't.xlsx'));
        expect(calls.map((c) => argAfter(c.args, '--convert-to'))).toEqual(['pdf', 'xlsx']);
        expect(result.recalculatedXlsx?.toString()).toBe('out-xlsx');
        expect(await readdir(workDir)).toEqual([]);
    });

    it('ненулевой код выхода: RenderUnavailableError, очистка выполнена', async () => {
        const { renderer } = make(okSpawn({ exitCode: 1 }));
        await expect(renderer.render(input('document', 'a.docx'))).rejects.toBeInstanceOf(
            RenderUnavailableError,
        );
        expect(await readdir(workDir)).toEqual([]);
    });

    it('нет выходного файла: RenderUnavailableError', async () => {
        const { renderer } = make(okSpawn({ skipOutput: true }));
        await expect(renderer.render(input('document', 'a.docx'))).rejects.toBeInstanceOf(
            RenderUnavailableError,
        );
    });

    it('нет бинарника (ENOENT): RenderUnavailableError', async () => {
        const { renderer } = make((_c, _a, o) => {
            calls.push({ command: _c, args: _a, detached: o.detached });
            const child = new FakeChild(1);
            queueMicrotask(() =>
                child.emit('error', Object.assign(new Error('spawn ENOENT'), { code: 'ENOENT' })),
            );
            return child;
        });
        await expect(renderer.render(input('document', 'a.docx'))).rejects.toBeInstanceOf(
            RenderUnavailableError,
        );
        expect(await readdir(workDir)).toEqual([]);
    });

    it('таймаут: SIGKILL группе процесса, RenderTimeoutError, очистка', async () => {
        const hang: SpawnRender = (c, a, o) => {
            calls.push({ command: c, args: a, detached: o.detached });
            return new FakeChild(777);
        };
        const { renderer, kill } = make(hang, 50);
        await expect(renderer.render(input('document', 'a.docx'))).rejects.toBeInstanceOf(
            RenderTimeoutError,
        );
        expect(kill).toHaveBeenCalledWith(777);
        expect(await readdir(workDir)).toEqual([]);
    });

    it('ожидание слота входит в общий дедлайн', async () => {
        const semaphore = new RenderSemaphore(1);
        const hold = await semaphore.acquire(Date.now() + 60_000);
        const renderer = new DocumentRenderer({
            executable: 'soffice-test',
            semaphore,
            timeoutMs: 50,
            spawn: okSpawn(),
            killProcessGroup: vi.fn(),
        });
        await expect(renderer.render(input('document', 'a.docx'))).rejects.toBeInstanceOf(
            RenderTimeoutError,
        );
        expect(calls).toHaveLength(0);
        hold();
    });

    it('слот освобождается после ошибки', async () => {
        const semaphore = new RenderSemaphore(1);
        const renderer = new DocumentRenderer({
            executable: 'soffice-test',
            semaphore,
            timeoutMs: 1_000,
            spawn: okSpawn({ exitCode: 2 }),
            killProcessGroup: vi.fn(),
        });
        await expect(renderer.render(input('document', 'a.docx'))).rejects.toBeInstanceOf(
            RenderUnavailableError,
        );
        const release = await semaphore.acquire(Date.now() + 100);
        release();
    });
});
