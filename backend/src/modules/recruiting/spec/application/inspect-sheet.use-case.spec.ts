import { describe, expect, it } from 'vitest';
import { RecruitingAccessDeniedError, SheetAccessDeniedError } from '../../application/errors';
import { InspectSheetUseCase } from '../../application/inspect-sheet.use-case';
import { RecruitingPermissionGuard } from '../../application/recruiting-permission-guard';
import { InvalidSheetLinkError } from '../../domain/errors';
import {
    InMemoryHhAccessToken,
    InMemoryRecruitingAccess,
    InMemorySpreadsheet,
} from '../support/in-memory-ports';

const URL = 'https://docs.google.com/spreadsheets/d/abc123/edit#gid=7';

function setup(headerRow: string[]): {
    access: InMemoryRecruitingAccess;
    sheet: InMemorySpreadsheet;
    useCase: InspectSheetUseCase;
} {
    const access = new InMemoryRecruitingAccess();
    access.allowed.add('u1');
    const sheet = new InMemorySpreadsheet();
    sheet.description = { spreadsheetId: 'abc123', sheetId: 7, sheetTitle: 'Кандидаты', headerRow };
    const useCase = new InspectSheetUseCase(
        new RecruitingPermissionGuard(access, new InMemoryHhAccessToken()),
        sheet,
    );
    return { access, sheet, useCase };
}

describe('InspectSheetUseCase', () => {
    it('находит колонки по заголовкам без учёта регистра и пробелов', async () => {
        const { useCase } = setup(['Имя', '  САММАРИ ', 'ссылка']);
        const result = await useCase.execute({ userId: 'u1', url: URL });
        expect(result.headersFound).toBe(true);
        expect(result.target).toMatchObject({
            spreadsheetId: 'abc123',
            sheetId: 7,
            sheetTitle: 'Кандидаты',
            linkColumn: 'C',
            summaryColumn: 'B',
            createHeaders: false,
        });
    });

    it('без заголовков предлагает первые свободные колонки и createHeaders=true', async () => {
        const { useCase } = setup(['Имя', '', 'Телефон']);
        const result = await useCase.execute({ userId: 'u1', url: URL });
        expect(result.headersFound).toBe(false);
        expect(result.target).toMatchObject({
            linkColumn: 'B',
            summaryColumn: 'D',
            createHeaders: true,
        });
    });

    it('пустой лист: A и B', async () => {
        const { useCase } = setup([]);
        const result = await useCase.execute({ userId: 'u1', url: URL });
        expect(result.target).toMatchObject({
            linkColumn: 'A',
            summaryColumn: 'B',
            createHeaders: true,
        });
    });

    it('при одном найденном заголовке второй берёт свободной колонкой', async () => {
        const { useCase } = setup(['Ссылка', 'Имя']);
        const result = await useCase.execute({ userId: 'u1', url: URL });
        expect(result.headersFound).toBe(false);
        expect(result.target).toMatchObject({
            linkColumn: 'A',
            summaryColumn: 'C',
            createHeaders: true,
        });
    });

    it('нет доступа: SheetAccessDeniedError с адресом сервисного аккаунта', async () => {
        const { sheet, useCase } = setup([]);
        sheet.error = new SheetAccessDeniedError(null);
        const error = await useCase.execute({ userId: 'u1', url: URL }).catch((e: unknown) => e);
        expect(error).toBeInstanceOf(SheetAccessDeniedError);
        expect((error as SheetAccessDeniedError).serviceAccountEmail).toBe(
            'bot@project.iam.gserviceaccount.com',
        );
    });

    it('без права к таблице обращений нет', async () => {
        const { access, sheet, useCase } = setup([]);
        access.allowed.clear();
        let described = 0;
        sheet.describeSheet = () => {
            described += 1;
            return Promise.reject(new Error('should not be called'));
        };
        await expect(useCase.execute({ userId: 'u1', url: URL })).rejects.toBeInstanceOf(
            RecruitingAccessDeniedError,
        );
        expect(described).toBe(0);
    });

    it('некорректная ссылка: InvalidSheetLinkError', async () => {
        const { useCase } = setup([]);
        await expect(
            useCase.execute({ userId: 'u1', url: 'https://example.com' }),
        ).rejects.toBeInstanceOf(InvalidSheetLinkError);
    });
});
