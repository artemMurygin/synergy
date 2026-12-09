import { InvalidSheetLinkError } from './errors';

const SPREADSHEET_PATH = /^\/spreadsheets\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]+)/;
const GID_PATTERN = /(?:^|[#?&])gid=(\d+)/;

export class SheetLink {
    private constructor(
        readonly spreadsheetId: string,
        readonly gid: number | null,
    ) {}

    static parse(url: string): SheetLink {
        const parsed = tryParseUrl(url.trim());
        if (parsed?.hostname !== 'docs.google.com') {
            throw new InvalidSheetLinkError('Ссылка не ведёт на Google Таблицу');
        }
        const match = SPREADSHEET_PATH.exec(parsed.pathname);
        if (match === null) {
            throw new InvalidSheetLinkError('Ссылка не ведёт на Google Таблицу');
        }
        const gidMatch = GID_PATTERN.exec(parsed.hash) ?? GID_PATTERN.exec(parsed.search);
        return new SheetLink(match[1], gidMatch === null ? null : Number(gidMatch[1]));
    }
}

function tryParseUrl(value: string): URL | null {
    try {
        return new URL(value);
    } catch {
        return null;
    }
}
