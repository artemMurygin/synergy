import { createHash } from 'node:crypto';

/** Версия файла: SHA-256 содержимого, сравнивается по значению. */
export class ContentHash {
    private constructor(readonly value: string) {}

    static of(content: Buffer): ContentHash {
        return new ContentHash(createHash('sha256').update(content).digest('hex'));
    }

    equals(other: ContentHash): boolean {
        return this.value === other.value;
    }
}
