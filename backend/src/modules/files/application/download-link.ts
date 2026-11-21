import type { DownloadTokenPort } from '../domain/ports/download-token.port';

export interface DownloadLink {
    url: string;
    expiresAt: Date;
}

/** Ссылка `/files/:id/content?token=…`: единый формат для всех способов её выдачи. */
export function buildDownloadLink(
    tokens: DownloadTokenPort,
    fileId: string,
    ttlSec: number,
): DownloadLink {
    const { token, expiresAt } = tokens.sign(fileId, ttlSec);
    return {
        url: `/files/${encodeURIComponent(fileId)}/content?token=${encodeURIComponent(token)}`,
        expiresAt,
    };
}
