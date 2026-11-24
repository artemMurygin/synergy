import { Injectable } from '@nestjs/common';
import { FILES_CONFIG } from '../../files/files.config';
import { TasksSettings } from '../domain/ports/tasks-settings.port';
import { TASKS_CONFIG } from '../tasks.config';

const BYTES_IN_MB = 1024 * 1024;

/** Лимиты вложений — из TASKS_CONFIG, TTL ссылок на скачивание — из FILES_CONFIG. */
@Injectable()
export class EnvTasksSettings extends TasksSettings {
    readonly maxFileSizeBytes = TASKS_CONFIG.base.maxFileSizeMb * BYTES_IN_MB;
    readonly maxFilesPerTask = TASKS_CONFIG.base.maxFilesPerTask;
    readonly downloadLinkTtlSec = FILES_CONFIG.base.downloadLinkTtlSec;
}
