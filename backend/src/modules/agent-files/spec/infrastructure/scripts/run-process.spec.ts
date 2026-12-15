import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runProcess } from '../../../infrastructure/scripts/run-process';

const node = process.execPath;

describe('runProcess', () => {
    it('объединяет stdout и stderr и возвращает код выхода', async () => {
        const result = await runProcess(
            node,
            ['-e', 'console.log("out"); console.error("err"); process.exit(3)'],
            { timeoutMs: 10_000, outputMaxChars: 1000 },
        );

        expect(result.exitCode).toBe(3);
        expect(result.timedOut).toBe(false);
        expect(result.output).toContain('out');
        expect(result.output).toContain('err');
        expect(result.discardedChars).toBe(0);
    });

    it('хранит голову и хвост вывода и считает отброшенное', async () => {
        const result = await runProcess(
            node,
            ['-e', 'process.stdout.write("A".repeat(100) + "B".repeat(100) + "C".repeat(100))'],
            { timeoutMs: 10_000, outputMaxChars: 50 },
        );

        expect(result.output).toBe('A'.repeat(50) + 'C'.repeat(50));
        expect(result.discardedChars).toBe(200);
    });

    it('по таймауту убивает всю группу процессов', async () => {
        const dir = await mkdtemp(join(tmpdir(), 'run-process-'));
        try {
            const marker = join(dir, 'child-alive');
            const code = `
                const { spawn } = require('node:child_process');
                spawn(process.execPath, ['-e', 'setTimeout(()=>require("fs").writeFileSync(${JSON.stringify(marker)},"x"),1500)'], { stdio: 'ignore' });
                setInterval(() => {}, 1000);
            `;
            await writeFile(join(dir, 's.js'), code);

            const result = await runProcess(node, [join(dir, 's.js')], {
                timeoutMs: 500,
                outputMaxChars: 1000,
            });
            await new Promise((resolve) => setTimeout(resolve, 2000));

            expect(result.timedOut).toBe(true);
            expect(result.exitCode).toBeNull();
            expect((await import('node:fs')).existsSync(marker)).toBe(false);
        } finally {
            await rm(dir, { recursive: true, force: true });
        }
    });

    it('передаёт только заданное окружение и рабочую папку', async () => {
        const dir = await mkdtemp(join(tmpdir(), 'run-process-'));
        try {
            const result = await runProcess(
                node,
                ['-e', 'console.log(JSON.stringify({ cwd: process.cwd(), env: process.env }))'],
                { timeoutMs: 10_000, outputMaxChars: 5000, cwd: dir, env: { ONLY: '1' } },
            );
            const parsed = JSON.parse(result.output) as {
                cwd: string;
                env: Record<string, string>;
            };

            expect(parsed.env).toEqual({ ONLY: '1' });
            expect(parsed.cwd.endsWith(dir.split('/').pop() ?? '')).toBe(true);
        } finally {
            await rm(dir, { recursive: true, force: true });
        }
    });

    it('отсутствие бинарника — ошибка', async () => {
        await expect(
            runProcess('/nonexistent/binary-xyz', [], { timeoutMs: 1000, outputMaxChars: 100 }),
        ).rejects.toThrow();
    });

    it('прерывание сигналом убивает процесс, код выхода null', async () => {
        const controller = new AbortController();
        const pending = runProcess(node, ['-e', 'setTimeout(() => {}, 60000)'], {
            timeoutMs: 30_000,
            outputMaxChars: 100,
            signal: controller.signal,
        });
        setTimeout(() => {
            controller.abort();
        }, 200);

        const result = await pending;

        expect(result.exitCode).toBeNull();
        expect(result.timedOut).toBe(false);
        expect(result.durationMs).toBeLessThan(10_000);
    });
});
