import { InvalidRemoteSpecError } from '../errors';

export const MAX_DOC_HTML_BYTES = 1024 * 1024;

const IMG_TAG = /<img\b[^>]*>/gi;
const IMG_SRC = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i;

/** HTML документа для импорта в Google Docs: непустой, до 1 МБ, картинки только data: URI. */
export class DocHtml {
    private constructor(readonly value: string) {}

    static of(html: string): DocHtml {
        if (!html.trim()) throw new InvalidRemoteSpecError('HTML документа пуст');
        if (Buffer.byteLength(html, 'utf8') > MAX_DOC_HTML_BYTES)
            throw new InvalidRemoteSpecError('HTML документа больше 1 МБ');
        for (const tag of html.match(IMG_TAG) ?? []) {
            const match = IMG_SRC.exec(tag);
            const src = (match?.[1] ?? match?.[2] ?? match?.[3] ?? '').trim();
            if (!/^data:/i.test(src))
                throw new InvalidRemoteSpecError(
                    'Изображения в HTML допустимы только как data: URI (внешние ссылки запрещены)',
                );
        }
        return new DocHtml(html);
    }
}
