import { chmod, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { OfficeTimeoutError } from '../../domain/errors';
import { createLibreOfficeProfile, runSoffice } from '../../infrastructure/libreoffice-profile';
import { parseXml, type XmlElement } from '../../infrastructure/ooxml-xml';

let dir: string;

beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'lo-profile-'));
});
afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
});

function items(root: XmlElement): Map<string, string> {
    const result = new Map<string, string>();
    for (const item of root.children) {
        if (typeof item === 'string') continue;
        const path = item.attrs['oor:path'] ?? '';
        for (const prop of item.children) {
            if (typeof prop === 'string') continue;
            const value = prop.children.find((c): c is XmlElement => typeof c !== 'string');
            const text = (value?.children ?? []).filter((c) => typeof c === 'string').join('');
            result.set(`${path}/${prop.attrs['oor:name'] ?? ''}`, text);
        }
    }
    return result;
}

async function writeScript(name: string, body: string): Promise<string> {
    const path = join(dir, name);
    await writeFile(path, `#!/bin/sh\n${body}\n`);
    await chmod(path, 0o755);
    return path;
}

describe('createLibreOfficeProfile', () => {
    it('пишет registrymodifications.xcu: пересчёт всегда, макросы выключены, ссылки не обновляются', async () => {
        await createLibreOfficeProfile(join(dir, 'profile'));
        const xml = await readFile(
            join(dir, 'profile', 'user', 'registrymodifications.xcu'),
            'utf8',
        );
        const settings = items(parseXml(xml));
        expect(settings.get('/org.openoffice.Office.Calc/Formula/Load/OOXMLRecalcMode')).toBe('0');
        expect(settings.get('/org.openoffice.Office.Calc/Formula/Load/ODFRecalcMode')).toBe('0');
        expect(
            settings.get('/org.openoffice.Office.Common/Security/Scripting/MacroSecurityLevel'),
        ).toBe('3');
        expect(
            settings.get('/org.openoffice.Office.Common/Security/Scripting/DisableMacrosExecution'),
        ).toBe('true');
        expect(settings.get('/org.openoffice.Office.Calc/Content/Update/Link')).toBe('2');
    });
});

describe('runSoffice', () => {
    it('передаёт обязательные флаги и одноразовый профиль, профиль удаляется', async () => {
        const argsFile = join(dir, 'args.txt');
        const profileSeen = join(dir, 'profile-seen.txt');
        const binary = await writeScript(
            'fake-soffice',
            `printf '%s\\n' "$@" > "${argsFile}"\nfor a in "$@"; do case "$a" in -env:UserInstallation=file://*) p="\${a#-env:UserInstallation=file://}"; ls "$p/user" > "${profileSeen}";; esac; done`,
        );
        const execDir = join(dir, 'exec');
        await import('node:fs/promises').then((fs) => fs.mkdir(execDir));

        const result = await runSoffice(['--convert-to', 'pdf', 'in.docx'], {
            timeoutMs: 5000,
            execDir,
            binary,
        });

        expect(result.exitCode).toBe(0);
        const args = (await readFile(argsFile, 'utf8')).trim().split('\n');
        expect(args.slice(0, 3)).toEqual(['--headless', '--norestore', '--nolockcheck']);
        expect(args[3]).toMatch(
            new RegExp(`^-env:UserInstallation=file://${execDir}/lo-[0-9a-f-]{36}$`),
        );
        expect(args.slice(4)).toEqual(['--convert-to', 'pdf', 'in.docx']);
        expect(await readFile(profileSeen, 'utf8')).toContain('registrymodifications.xcu');
        expect((await readdir(execDir)).filter((n) => n.startsWith('lo-'))).toEqual([]);
    });

    it('по таймауту убивает группу процессов, бросает OfficeTimeoutError и удаляет профиль', async () => {
        const pidFile = join(dir, 'child.pid');
        const binary = await writeScript(
            'slow-soffice',
            `sleep 30 &\necho $! > "${pidFile}"\nwait`,
        );
        const execDir = join(dir, 'exec');
        await import('node:fs/promises').then((fs) => fs.mkdir(execDir));

        await expect(runSoffice(['x'], { timeoutMs: 400, execDir, binary })).rejects.toBeInstanceOf(
            OfficeTimeoutError,
        );

        const childPid = Number((await readFile(pidFile, 'utf8')).trim());
        await new Promise((r) => setTimeout(r, 100));
        expect(() => process.kill(childPid, 0)).toThrow();
        expect((await readdir(execDir)).filter((n) => n.startsWith('lo-'))).toEqual([]);
    });

    it('в strict-режиме оборачивает вызов в bwrap без сети', async () => {
        const argsFile = join(dir, 'bwrap-args.txt');
        const bwrap = await writeScript('fake-bwrap', `printf '%s\\n' "$@" > "${argsFile}"`);
        const execDir = join(dir, 'exec');
        await import('node:fs/promises').then((fs) => fs.mkdir(execDir));

        await runSoffice(['--convert-to', 'pdf', 'in.docx'], {
            timeoutMs: 5000,
            execDir,
            binary: 'soffice',
            bwrap,
        });

        const args = (await readFile(argsFile, 'utf8')).trim().split('\n');
        expect(args).toContain('--unshare-all');
        expect(args).not.toContain('--share-net');
        const sep = args.indexOf('--');
        expect(args[sep + 1]).toBe('soffice');
        expect(args.slice(sep + 2, sep + 5)).toEqual([
            '--headless',
            '--norestore',
            '--nolockcheck',
        ]);
        const bindIndex = args.indexOf('--bind');
        expect(args.slice(bindIndex + 1, bindIndex + 3)).toEqual([execDir, execDir]);
    });
});
