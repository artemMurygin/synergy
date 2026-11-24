import { Injectable } from '@nestjs/common';
import { FilesSettingsPort } from '../domain/ports/files-settings.port';
import { FILES_CONFIG } from '../files.config';

const BYTES_IN_MB = 1024 * 1024;

@Injectable()
export class FilesSettings extends FilesSettingsPort {
    readonly maxRecordingBytes = FILES_CONFIG.base.maxRecordingMb * BYTES_IN_MB;
    readonly maxDocumentBytes = FILES_CONFIG.base.maxDocumentMb * BYTES_IN_MB;
    readonly maxImageBytes = FILES_CONFIG.base.maxImageMb * BYTES_IN_MB;
    readonly downloadLinkTtlSec = FILES_CONFIG.base.downloadLinkTtlSec;
}
