import { Injectable } from '@nestjs/common';
import { SheetLink } from '../domain/sheet-link';
import { SheetTarget } from '../domain/sheet-target';
import { SpreadsheetPort } from '../domain/ports/spreadsheet.port';
import { SheetAccessDeniedError } from './errors';
import { RecruitingPermissionGuard } from './recruiting-permission-guard';

export interface InspectSheetInput {
    userId: string;
    url: string;
}

export interface SheetInspection {
    target: SheetTarget;
    headersFound: boolean;
}

const LINK_HEADER = 'ссылка';
const SUMMARY_HEADER = 'саммари';
const MAX_COLUMN_INDEX = 26 * 27 - 1; // ZZ

@Injectable()
export class InspectSheetUseCase {
    constructor(
        private readonly guard: RecruitingPermissionGuard,
        private readonly spreadsheet: SpreadsheetPort,
    ) {}

    async execute(input: InspectSheetInput): Promise<SheetInspection> {
        await this.guard.ensureCanScreen(input.userId);
        const link = SheetLink.parse(input.url);
        const description = await this.spreadsheet.describeSheet(link).catch((error: unknown) => {
            if (error instanceof SheetAccessDeniedError) {
                throw new SheetAccessDeniedError(this.spreadsheet.serviceAccountEmail());
            }
            throw error;
        });

        const headers = description.headerRow.map(normalize);
        const foundLink = headers.indexOf(LINK_HEADER);
        const foundSummary = headers.indexOf(SUMMARY_HEADER);
        const headersFound = foundLink >= 0 && foundSummary >= 0;

        const taken = new Set<number>([foundLink, foundSummary].filter((index) => index >= 0));
        const linkIndex = foundLink >= 0 ? foundLink : nextFree(headers, taken);
        taken.add(linkIndex);
        const summaryIndex = foundSummary >= 0 ? foundSummary : nextFree(headers, taken);

        return {
            headersFound,
            target: SheetTarget.create({
                spreadsheetId: description.spreadsheetId,
                sheetId: description.sheetId,
                sheetTitle: description.sheetTitle,
                linkColumn: columnLetter(linkIndex),
                summaryColumn: columnLetter(summaryIndex),
                createHeaders: !headersFound,
            }),
        };
    }
}

function normalize(value: string): string {
    return value.replace(/\s+/g, '').toLowerCase();
}

function nextFree(headers: string[], taken: Set<number>): number {
    for (let index = 0; index <= MAX_COLUMN_INDEX; index += 1) {
        if (!taken.has(index) && (headers[index] ?? '') === '') return index;
    }
    return MAX_COLUMN_INDEX;
}

function columnLetter(index: number): string {
    const letter = (n: number): string => String.fromCharCode(65 + n);
    return index < 26 ? letter(index) : letter(Math.floor(index / 26) - 1) + letter(index % 26);
}
