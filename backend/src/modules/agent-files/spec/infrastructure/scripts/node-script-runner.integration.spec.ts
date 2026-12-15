import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ScriptRunOutput } from '../../../domain/ports/script-runner.port';
import { NodeScriptRunner } from '../../../infrastructure/scripts/node-script-runner';

const hasPptxgenjs = ((): boolean => {
    try {
        require.resolve('pptxgenjs');
        return true;
    } catch {
        return false;
    }
})();

describe('NodeScriptRunner (настоящий Node)', () => {
    let base: string;
    let workspace: string;
    let runner: NodeScriptRunner;

    beforeEach(async () => {
        base = await mkdtemp(join(tmpdir(), 'node-script-'));
        workspace = join(base, 'run');
        await mkdir(workspace);
        runner = new NodeScriptRunner({ memoryMb: 512, outputMaxChars: 20_000 });
    });

    afterEach(async () => {
        delete process.env.SECRET_PROBE;
        await rm(base, { recursive: true, force: true });
    });

    async function run(code: string, timeoutSec = 30): Promise<ScriptRunOutput> {
        const scriptPath = join(workspace, '.script.cjs');
        await writeFile(scriptPath, code);
        return runner.run({ workspaceDir: workspace, scriptPath, timeoutSec });
    }

    it('создаёт xlsx и docx в рабочей папке', async () => {
        const result = await run(`
            const ExcelJS = require('exceljs');
            const docx = require('docx');
            (async () => {
                const wb = new ExcelJS.Workbook();
                wb.addWorksheet('Лист').addRow([1, 2, 3]);
                await wb.xlsx.writeFile('a.xlsx');
                const doc = new docx.Document({ sections: [{ children: [new docx.Paragraph('привет')] }] });
                require('node:fs').writeFileSync('b.docx', await docx.Packer.toBuffer(doc));
            })().catch((e) => { console.error(e); process.exit(1); });
        `);

        expect(result.output).toBe('');
        expect(result.exitCode).toBe(0);
        expect(existsSync(join(workspace, 'a.xlsx'))).toBe(true);
        expect(existsSync(join(workspace, 'b.docx'))).toBe(true);
    });

    it.skipIf(!hasPptxgenjs)('создаёт pptx в рабочей папке', async () => {
        const result = await run(`
            const PptxGenJS = require('pptxgenjs');
            const pptx = new PptxGenJS();
            pptx.addSlide().addText('привет', { x: 1, y: 1, w: 4, h: 1 });
            pptx.writeFile({ fileName: 'c.pptx' }).catch((e) => { console.error(e); process.exit(1); });
        `);

        expect(result.exitCode).toBe(0);
        expect(existsSync(join(workspace, 'c.pptx'))).toBe(true);
    });

    // Сеть в модели разрешений появилась в Node 25 (`--allow-net`); в Node 24 она не ограничивается.
    it.skipIf(Number(process.versions.node.split('.')[0]) < 25)(
        'запрещает сеть: fetch и node:http',
        async () => {
            const result = await run(`
            const report = (label, error) => console.log(label + ':' + (error.code ?? error.cause?.code ?? error.name));
            (async () => {
                try { await fetch('http://127.0.0.1:1'); console.log('fetch:ok'); }
                catch (e) { report('fetch', e); }
                try {
                    await new Promise((resolve, reject) => {
                        require('node:http').get('http://127.0.0.1:1', resolve).on('error', reject);
                    });
                    console.log('http:ok');
                } catch (e) { report('http', e); }
            })();
        `);

            // ECONNREFUSED означал бы, что запрос ушёл в сеть; ожидается отказ модели разрешений.
            expect(result.output).not.toContain('ok');
            expect(result.output).not.toContain('ECONNREFUSED');
            expect(result.output).toMatch(/fetch:/);
            expect(result.output).toMatch(/http:/);
        },
    );

    it('запрещает чтение вне папки: /etc/hosts и соседний файл', async () => {
        await writeFile(join(base, 'neighbour.txt'), 'secret');

        const result = await run(`
            const fs = require('node:fs');
            for (const path of ['/etc/hosts', '../neighbour.txt']) {
                try { fs.readFileSync(path); console.log(path + ':ok'); }
                catch (e) { console.log(path + ':' + e.code); }
            }
        `);

        expect(result.output).toContain('/etc/hosts:ERR_ACCESS_DENIED');
        expect(result.output).toContain('../neighbour.txt:ERR_ACCESS_DENIED');
    });

    it('запрещает запись вне папки', async () => {
        const result = await run(`
            try { require('node:fs').writeFileSync('../escape.txt', 'x'); console.log('ok'); }
            catch (e) { console.log(e.code); }
        `);

        expect(result.output).toContain('ERR_ACCESS_DENIED');
        expect(existsSync(join(base, 'escape.txt'))).toBe(false);
    });

    it('запрещает child_process.spawn', async () => {
        const result = await run(`
            try { require('node:child_process').spawn('ls'); console.log('ok'); }
            catch (e) { console.log(e.code); }
        `);

        expect(result.output).toContain('ERR_ACCESS_DENIED');
    });

    it('не передаёт переменные окружения backend', async () => {
        process.env.SECRET_PROBE = 'top-secret';

        const result = await run(`console.log(JSON.stringify(Object.keys(process.env)))`);

        expect(result.output).not.toContain('SECRET_PROBE');
        expect(result.output).not.toContain('top-secret');
        expect(JSON.parse(result.output.trim())).toEqual(['NODE_PATH']);
    });

    it('бесконечный цикл завершается по таймауту', async () => {
        const result = await run('while (true) {}', 1);

        expect(result.timedOut).toBe(true);
        expect(result.exitCode).toBeNull();
    });
});
