/**
 * Перенос вложений задач с локального диска (бывший TASKS_STORAGE_DIR) в S3.
 *
 *   npm run tasks:attachments-to-s3 -- [--dir=./storage/tasks] [--dry-run]
 *
 * Берёт файлы `<dir>/<xx>/<uuid>` и кладёт их в бакет `S3_BUCKET` под ключом
 * `task-attachments/<uuid>`; `storage_key` в базе не меняется. Объект, который уже есть в бакете,
 * пропускается, поэтому скрипт можно перезапускать. Тип содержимого берётся из `task_attachment`.
 * Локальные файлы не удаляются: после проверки каталог удаляют вручную.
 */
import 'dotenv/config';
import { createReadStream } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createPool, sql } from 'slonik';
import { z } from 'zod';
import { ObjectStorage } from '../../src/modules/files/infrastructure/s3/object-storage';
import { attachmentObjectKey } from '../../src/modules/tasks/infrastructure/object-storage-file-storage';
import { validateEnv } from '../../src/shared/config/env.schema';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function option(name: string): string | undefined {
    const found = process.argv.find((a) => a.startsWith(`--${name}=`));
    return found?.slice(name.length + 3);
}

async function listStoredFiles(dir: string): Promise<{ key: string; path: string }[]> {
    const entries = await readdir(dir, { recursive: true, withFileTypes: true });
    return entries
        .filter((e) => e.isFile() && UUID.test(e.name))
        .map((e) => ({ key: e.name, path: join(e.parentPath, e.name) }));
}

async function main(): Promise<void> {
    const dir = resolve(option('dir') ?? './storage/tasks');
    const dryRun = process.argv.includes('--dry-run');
    const env = validateEnv(process.env);

    const files = await listStoredFiles(dir);
    console.log(`Каталог ${dir}: файлов ${String(files.length)}`);
    if (files.length === 0) return;

    const pool = await createPool(env.POSTGRES_URL);
    const rows = await pool.any(
        sql.type(z.object({ storage_key: z.string(), content_type: z.string() }))`
            SELECT storage_key, content_type FROM task_attachment`,
    );
    await pool.end();
    const contentTypes = new Map(rows.map((r) => [r.storage_key, r.content_type]));

    const storage = new ObjectStorage({
        endpoint: env.S3_ENDPOINT,
        region: env.S3_REGION,
        accessKeyId: env.S3_ACCESS_KEY,
        secretAccessKey: env.S3_SECRET_KEY,
        bucket: env.S3_BUCKET,
        forcePathStyle: env.S3_FORCE_PATH_STYLE,
    });
    if (!dryRun) await storage.ensureBucket();

    const stats = { uploaded: 0, existing: 0, orphan: 0, failed: 0 };
    for (const file of files) {
        const contentType = contentTypes.get(file.key);
        if (contentType === undefined) {
            // Файл без строки в базе (вложение удалили, а файл остался) — не переносим.
            stats.orphan += 1;
            continue;
        }
        const objectKey = attachmentObjectKey(file.key);
        const existing = await storage.get(objectKey);
        if (existing !== null) {
            existing.destroy();
            stats.existing += 1;
            continue;
        }
        if (dryRun) {
            stats.uploaded += 1;
            continue;
        }
        try {
            await storage.put(createReadStream(file.path), {
                key: objectKey,
                contentType,
                maxBytes: Number.MAX_SAFE_INTEGER,
            });
            stats.uploaded += 1;
        } catch (error) {
            stats.failed += 1;
            console.error(`Не перенесён ${file.key}: ${String(error)}`);
        }
    }

    const missing = rows.filter((r) => !files.some((f) => f.key === r.storage_key)).length;
    console.log(
        `${dryRun ? '[dry-run] будет перенесено' : 'Перенесено'}: ${String(stats.uploaded)}, ` +
            `уже в S3: ${String(stats.existing)}, без строки в базе: ${String(stats.orphan)}, ` +
            `ошибок: ${String(stats.failed)}; вложений в базе без файла на диске: ${String(missing)}`,
    );
    if (stats.failed > 0) process.exitCode = 1;
}

main().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
});
