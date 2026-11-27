import { randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';
import { PinoLogger } from 'nestjs-pino';
import { Client } from 'pg';
import { createPool, type DatabasePool } from 'slonik';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { migrate } from '../../../database/postgres/migrator';
import { TransactionRunner } from '../../../database/postgres/transaction-runner';
import { DomainEventPublisherPort } from '../../../shared/ddd';
import { CreateDownloadLinkForProcessingUseCase } from '../../files/application/create-download-link-for-processing.use-case';
import { DeletePinnedFileUseCase } from '../../files/application/delete-pinned-file.use-case';
import { PinFilesUseCase } from '../../files/application/pin-files.use-case';
import { FilesClockPort } from '../../files/domain/ports/clock.port';
import { ObjectStoragePort } from '../../files/domain/ports/object-storage.port';
import { DownloadTokenPort } from '../../files/domain/ports/download-token.port';
import { type FilesSettingsPort } from '../../files/domain/ports/files-settings.port';
import { StoredFileRepository } from '../../files/infrastructure/persistence/stored-file.repository';
import { DeleteRequestAttachmentUseCase } from '../application/delete-request-attachment.use-case';
import { CreateRequestAttachmentLinkUseCase } from '../application/create-request-attachment-link.use-case';
import { SubmitRequestUseCase } from '../application/submit-request.use-case';
import {
    RequestAttachmentGoneError,
    RequestAttachmentInUseError,
    RequestAttachmentNotFoundError,
} from '../domain/errors';
import { Clock } from '../domain/ports/clock.port';
import { RequestAttachmentFiles } from './files/request-attachment-files';
import { SlonikRequestQuery } from './slonik-request.query';
import { SlonikRequestRepository } from './slonik-request.repository';

// Интеграционный тест: нужна PostgreSQL. Без PROGRAMS_ETL_TEST_ADMIN_URL тест пропускается.
const adminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;

function withDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = `/${database}`;
    return parsed.toString();
}

const NOW = new Date('2026-02-01T10:00:00.000Z');

class FixedClock extends Clock {
    now(): Date {
        return NOW;
    }
}

class FixedFilesClock extends FilesClockPort {
    now(): Date {
        return NOW;
    }
}

class SilentEvents extends DomainEventPublisherPort {
    publish(): Promise<void> {
        return Promise.resolve();
    }
}

/** Фейковое хранилище S3: помнит удалённые ключи, `deleteError` имитирует сбой. */
class FakeStorage extends ObjectStoragePort {
    readonly deleted: string[] = [];
    deleteError: Error | null = null;

    put(): Promise<{ sizeBytes: number }> {
        return Promise.resolve({ sizeBytes: 0 });
    }
    get(): Promise<Readable | null> {
        return Promise.resolve(null);
    }
    delete(key: string): Promise<void> {
        if (this.deleteError !== null) return Promise.reject(this.deleteError);
        this.deleted.push(key);
        return Promise.resolve();
    }
    deleteByPrefix(): Promise<void> {
        return Promise.resolve();
    }
    ensureBucket(): Promise<void> {
        return Promise.resolve();
    }
}

class FakeTokens extends DownloadTokenPort {
    sign(fileId: string, ttlSec: number): { token: string; expiresAt: Date } {
        return { token: `t-${fileId}`, expiresAt: new Date(NOW.getTime() + ttlSec * 1000) };
    }
    verify(): boolean {
        return true;
    }
}

const settings: FilesSettingsPort = {
    maxRecordingBytes: 1,
    maxDocumentBytes: 1,
    maxImageBytes: 1,
    downloadLinkTtlSec: 300,
};

const body = {
    title: 'Сводка',
    currentProcess: 'Собираю вручную',
    desiredOutcome: 'Само',
    dataSources: 'CRM',
    companyBenefit: 'Время',
    priorUsage: { used: false },
    frequency: { count: 1, period: 'week' },
    minutesPerRun: 10,
    peopleCount: 2,
} as const;

describe.skipIf(adminUrl === undefined)('Вложения заявки: атомарность на реальной БД', () => {
    const dbName = `portal_attach_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    let client: Client;
    let pool: DatabasePool;
    let transactions: TransactionRunner;
    let requests: SlonikRequestRepository;
    let storage: FakeStorage;
    let adapter: RequestAttachmentFiles;
    let submit: SubmitRequestUseCase;
    let link: CreateRequestAttachmentLinkUseCase;
    let remove: DeleteRequestAttachmentUseCase;
    let alice: string;
    let bob: string;

    async function addUser(login: string): Promise<string> {
        const id = randomUUID();
        await client.query(
            'INSERT INTO auth_users (id, login, password_hash, is_active) VALUES ($1, $2, $3, true)',
            [id, login, '$argon2id$fake'],
        );
        return id;
    }

    async function insertFile(
        ownerId: string,
        kind: 'document' | 'image' = 'document',
    ): Promise<string> {
        const mime = kind === 'document' ? 'application/pdf' : 'image/png';
        const { rows } = await client.query<{ id: string }>(
            `INSERT INTO stored_file
                 (owner_id, original_name, media_type, kind, size_bytes, storage_key,
                  expires_at, uploaded_at)
             VALUES ($1, 'f', $2, $3, 10, $4, now() + interval '30 days', now())
             RETURNING id`,
            [ownerId, mime, kind, `key-${randomUUID()}`],
        );
        return rows[0]?.id ?? '';
    }

    interface FileRow {
        status: string;
        pinned_at: Date | null;
        expires_at: Date | null;
        held_until: Date | null;
    }

    async function fileRow(id: string): Promise<FileRow | undefined> {
        const { rows } = await client.query<FileRow>(
            'SELECT status, pinned_at, expires_at, held_until FROM stored_file WHERE id = $1',
            [id],
        );
        return rows[0];
    }

    async function count(table: string): Promise<number> {
        const { rows } = await client.query<{ count: number }>(
            `SELECT count(*)::int AS count FROM ${table}`,
        );
        return rows[0]?.count ?? 0;
    }

    beforeAll(async () => {
        const admin = new Client({ connectionString: adminUrl });
        await admin.connect();
        await admin.query(`CREATE DATABASE ${dbName}`);
        await admin.end();
        const dbUrl = withDatabase(adminUrl ?? '', dbName);
        await migrate(dbUrl);
        client = new Client({ connectionString: dbUrl });
        await client.connect();
        pool = await createPool(dbUrl);
        transactions = new TransactionRunner(
            pool,
            new PinoLogger({ pinoHttp: { level: 'silent' } }),
        );
        requests = new SlonikRequestRepository(transactions);
        const query = new SlonikRequestQuery(transactions);
        const files = new StoredFileRepository(transactions);
        storage = new FakeStorage();
        const filesClock = new FixedFilesClock();
        adapter = new RequestAttachmentFiles(
            new PinFilesUseCase(files, filesClock),
            new DeletePinnedFileUseCase(
                files,
                storage,
                filesClock,
                transactions,
                new SilentEvents(),
                new PinoLogger({ pinoHttp: { level: 'silent' } }),
            ),
            new CreateDownloadLinkForProcessingUseCase(files, new FakeTokens(), settings),
        );
        submit = new SubmitRequestUseCase(requests, query, adapter, transactions, new FixedClock());
        link = new CreateRequestAttachmentLinkUseCase(query, adapter);
        remove = new DeleteRequestAttachmentUseCase(requests, adapter, transactions);
    }, 60_000);

    afterAll(async () => {
        await pool.end();
        await client.end();
        const admin = new Client({ connectionString: adminUrl });
        await admin.connect();
        await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
        await admin.end();
    });

    beforeEach(async () => {
        storage.deleted.length = 0;
        storage.deleteError = null;
        await client.query('DELETE FROM portal_requests');
        await client.query('DELETE FROM stored_file');
        await client.query('DELETE FROM auth_users');
        alice = await addUser('alice');
        bob = await addUser('bob');
    });

    it('подача с документом и изображением закрепляет оба файла', async () => {
        const doc = await insertFile(alice);
        const image = await insertFile(alice, 'image');
        const view = await submit.execute({
            ...body,
            authorId: alice,
            attachmentFileIds: [doc, image],
        });
        expect(view.attachments.map((a) => a.fileId)).toEqual([doc, image]);
        for (const id of [doc, image]) {
            const row = await fileRow(id);
            expect(row?.pinned_at).not.toBeNull();
            expect(row?.expires_at).toBeNull();
            expect(row?.held_until).toBeNull();
        }
    });

    it('чужой второй файл: заявки нет, первый файл не закреплён', async () => {
        const mine = await insertFile(alice);
        const foreign = await insertFile(bob);
        await expect(
            submit.execute({ ...body, authorId: alice, attachmentFileIds: [mine, foreign] }),
        ).rejects.toBeInstanceOf(RequestAttachmentNotFoundError);
        expect(await count('portal_requests')).toBe(0);
        expect((await fileRow(mine))?.pinned_at).toBeNull();
    });

    it('уже закреплённый файл другой заявки: InUse, ничего не меняется', async () => {
        const first = await insertFile(alice);
        const second = await insertFile(alice);
        await submit.execute({ ...body, authorId: alice, attachmentFileIds: [first] });
        await expect(
            submit.execute({ ...body, authorId: alice, attachmentFileIds: [second, first] }),
        ).rejects.toBeInstanceOf(RequestAttachmentInUseError);
        await expect(
            submit.execute({ ...body, authorId: alice, attachmentFileIds: [second, first] }),
        ).rejects.toMatchObject({ fileId: first });
        expect(await count('portal_requests')).toBe(1);
        expect((await fileRow(second))?.pinned_at).toBeNull();
    });

    it('ошибка вставки заявки откатывает закрепление', async () => {
        const doc = await insertFile(alice);
        // Автора нет в auth_users: нарушение внешнего ключа при вставке заявки.
        await expect(
            submit.execute({ ...body, authorId: randomUUID(), attachmentFileIds: [doc] }),
        ).rejects.toBeDefined();
        expect(await count('portal_requests')).toBe(0);
        expect((await fileRow(doc))?.pinned_at).toBeNull();
    });

    it('удаление вложения убирает строку и помечает файл deleted; ссылка потом даёт 410', async () => {
        const doc = await insertFile(alice);
        const view = await submit.execute({ ...body, authorId: alice, attachmentFileIds: [doc] });
        const given = await link.execute({
            actorId: alice,
            roles: [],
            requestId: view.id,
            fileId: doc,
        });
        expect(given.url).toContain(doc);

        await remove.execute({ actorId: alice, roles: [], requestId: view.id, fileId: doc });

        expect(await count('portal_request_attachments')).toBe(0);
        expect((await fileRow(doc))?.status).toBe('deleted');
        expect(storage.deleted).toHaveLength(1);
        // Связи уже нет: по заявке ссылка даёт 404, а прямой запрос к файлу - 410.
        await expect(
            link.execute({ actorId: alice, roles: [], requestId: view.id, fileId: doc }),
        ).rejects.toBeInstanceOf(RequestAttachmentNotFoundError);
        await expect(adapter.createDownloadLink(doc)).rejects.toBeInstanceOf(
            RequestAttachmentGoneError,
        );
    });

    it('объект в хранилище удаляется только после коммита: откат оставляет и объект, и вложение', async () => {
        const doc = await insertFile(alice);
        const view = await submit.execute({ ...body, authorId: alice, attachmentFileIds: [doc] });

        await expect(
            transactions.run(async () => {
                await remove.execute({
                    actorId: alice,
                    roles: [],
                    requestId: view.id,
                    fileId: doc,
                });
                throw new Error('rollback');
            }),
        ).rejects.toThrow('rollback');

        expect(storage.deleted).toEqual([]);
        expect(await count('portal_request_attachments')).toBe(1);
        const row = await fileRow(doc);
        expect(row?.status).toBe('active');
        expect(row?.pinned_at).not.toBeNull();
    });

    it('сбой storage.delete после коммита: вложение удалено, файл deleted', async () => {
        const doc = await insertFile(alice);
        const view = await submit.execute({ ...body, authorId: alice, attachmentFileIds: [doc] });
        storage.deleteError = new Error('s3 down');

        await remove.execute({ actorId: alice, roles: [], requestId: view.id, fileId: doc });

        expect(await count('portal_request_attachments')).toBe(0);
        expect((await fileRow(doc))?.status).toBe('deleted');
    });

    it('повторное удаление по устаревшему снимку заявки (гонка) даёт 404', async () => {
        const doc = await insertFile(alice);
        const view = await submit.execute({ ...body, authorId: alice, attachmentFileIds: [doc] });
        // Второй запрос прочитал заявку до коммита первого: вложение в снимке ещё есть.
        const stale = await requests.findById(view.id);
        const input = { actorId: alice, roles: [], requestId: view.id, fileId: doc };
        await remove.execute(input);
        const findById = vi.spyOn(requests, 'findById').mockResolvedValueOnce(stale);

        await expect(remove.execute(input)).rejects.toBeInstanceOf(RequestAttachmentNotFoundError);

        findById.mockRestore();
        expect(storage.deleted).toHaveLength(1);
    });
});
