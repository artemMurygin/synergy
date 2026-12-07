import { randomUUID } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { OfficeTimeoutError } from '../domain/errors';
import { runProcess, type ProcessResult } from './run-process';
import { buildSandboxCommand } from './sandbox-command';

/** Настройки профиля: пересчёт при загрузке всегда, макросы выключены, внешние ссылки не обновляются. */
const XCU = `<?xml version="1.0" encoding="UTF-8"?>
<oor:items xmlns:oor="http://openoffice.org/2001/registry" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
<item oor:path="/org.openoffice.Office.Calc/Formula/Load"><prop oor:name="OOXMLRecalcMode" oor:op="fuse"><value>0</value></prop></item>
<item oor:path="/org.openoffice.Office.Calc/Formula/Load"><prop oor:name="ODFRecalcMode" oor:op="fuse"><value>0</value></prop></item>
<item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="MacroSecurityLevel" oor:op="fuse"><value>3</value></prop></item>
<item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="DisableMacrosExecution" oor:op="fuse"><value>true</value></prop></item>
<item oor:path="/org.openoffice.Office.Calc/Content/Update"><prop oor:name="Link" oor:op="fuse"><value>2</value></prop></item>
</oor:items>
`;

/** Создаёт профиль LibreOffice: `<dir>/user/registrymodifications.xcu`. */
export async function createLibreOfficeProfile(dir: string): Promise<void> {
    const userDir = join(dir, 'user');
    await mkdir(userDir, { recursive: true });
    await writeFile(join(userDir, 'registrymodifications.xcu'), XCU, 'utf8');
}

export interface RunSofficeOptions {
    timeoutMs: number;
    /** Служебный каталог запуска: в нём создаётся профиль, он же HOME/TMPDIR. */
    execDir: string;
    /** Бинарник LibreOffice (по умолчанию `soffice`). */
    binary?: string;
    /** Путь к bwrap: задан только в strict-режиме при доступном bwrap; сети нет. */
    bwrap?: string;
    /** Дополнительные каталоги на запись внутри bwrap (рабочие каталоги операции). */
    writableDirs?: readonly string[];
}

const BASE_FLAGS = ['--headless', '--norestore', '--nolockcheck'] as const;

/**
 * Запускает soffice с одноразовым профилем (удаляется в finally). По таймауту группа процессов
 * убивается и бросается OfficeTimeoutError.
 */
export async function runSoffice(
    args: readonly string[],
    options: RunSofficeOptions,
): Promise<ProcessResult> {
    const profileDir = join(options.execDir, `lo-${randomUUID()}`);
    try {
        await createLibreOfficeProfile(profileDir);
        const sofficeArgs = [...BASE_FLAGS, `-env:UserInstallation=file://${profileDir}`, ...args];
        const binary = options.binary ?? 'soffice';
        const env = {
            PATH: process.env.PATH ?? '/usr/bin:/bin',
            HOME: options.execDir,
            TMPDIR: options.execDir,
            LANG: process.env.LANG ?? 'C.UTF-8',
        };
        const launch =
            options.bwrap === undefined
                ? { command: binary, args: sofficeArgs }
                : buildSandboxCommand({
                      bwrap: options.bwrap,
                      command: binary,
                      args: sofficeArgs,
                      writableDirs: [options.execDir, ...(options.writableDirs ?? [])],
                      env,
                      chdir: options.execDir,
                  });
        const result = await runProcess(launch.command, launch.args, {
            timeoutMs: options.timeoutMs,
            cwd: options.execDir,
            env,
        });
        if (result.timedOut) throw new OfficeTimeoutError();
        return result;
    } finally {
        await rm(profileDir, { recursive: true, force: true });
    }
}
