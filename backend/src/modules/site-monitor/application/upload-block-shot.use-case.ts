import { Readable } from 'node:stream';
import { Injectable } from '@nestjs/common';
import { BlockKey } from '../domain/block-key';
import { ShotSide } from '../domain/block-shot';
import { CardKey } from '../domain/card-key';
import {
    InvalidShotImageError,
    RunNotFoundError,
    RunNotUploadingError,
    ShotNotExpectedError,
} from '../domain/errors';
import { ShotStoragePort } from '../domain/ports/shot-storage.port';
import { SiteMonitorRunRepositoryPort } from '../domain/ports/site-monitor-run-repository.port';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export interface UploadBlockShotCommand {
    uploadId: string;
    cardKey: string;
    blockKey: string;
    side: string;
    body: Readable;
}

export function shotObjectKey(
    runId: string,
    cardKey: string,
    blockKey: string,
    side: string,
): string {
    return `site-monitor/${runId}/${cardKey}/${blockKey}-${side}.png`;
}

@Injectable()
export class UploadBlockShotUseCase {
    constructor(
        private readonly runs: SiteMonitorRunRepositoryPort,
        private readonly storage: ShotStoragePort,
    ) {}

    async execute(command: UploadBlockShotCommand): Promise<void> {
        const cardKey = CardKey.parse(command.cardKey);
        const blockKey = BlockKey.parse(command.blockKey);
        const side = ShotSide.parse(command.side);

        const run = await this.runs.findById(command.uploadId);
        if (run === null) throw new RunNotFoundError(command.uploadId);
        if (run.status !== 'uploading') throw new RunNotUploadingError(run.id);
        const expected = run.shots.some(
            (shot) => shot.expected && shot.matches(cardKey, blockKey, side),
        );
        if (!expected) throw new ShotNotExpectedError(cardKey.value, blockKey.value, side);

        const body = await verifyPng(command.body);
        const objectKey = shotObjectKey(run.id, cardKey.value, blockKey.value, side);
        const { sizeBytes } = await this.storage.put(objectKey, body);

        // Точечная запись одного снимка: параллельные PUT и publish не затирают друг друга.
        const recorded = await this.runs.recordShot({
            runId: run.id,
            cardKey: cardKey.value,
            blockKey: blockKey.value,
            side,
            objectKey,
            sizeBytes,
        });
        if (!recorded) throw new RunNotUploadingError(run.id);
    }
}

/** Читает начало потока, проверяет сигнатуру PNG и возвращает поток с тем же содержимым. */
async function verifyPng(body: Readable): Promise<Readable> {
    const iterator = body[Symbol.asyncIterator]();
    let head = Buffer.alloc(0);
    while (head.length < PNG_SIGNATURE.length) {
        const next = await iterator.next();
        if (next.done === true) break;
        head = Buffer.concat([head, Buffer.from(next.value as Uint8Array)]);
    }
    if (!head.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) {
        body.destroy();
        throw new InvalidShotImageError();
    }
    return Readable.from(
        (async function* replay(): AsyncGenerator<Buffer> {
            yield head;
            for (;;) {
                const next = await iterator.next();
                if (next.done === true) return;
                yield Buffer.from(next.value as Uint8Array);
            }
        })(),
    );
}
