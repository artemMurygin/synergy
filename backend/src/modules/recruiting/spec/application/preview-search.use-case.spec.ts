import { describe, expect, it } from 'vitest';
import {
    HhAuthorizationLostError,
    HhDailyLimitError,
    HhInvalidParamsError,
    RecruitingAccessDeniedError,
} from '../../application/errors';
import { PreviewSearchUseCase } from '../../application/preview-search.use-case';
import { RecruitingPermissionGuard } from '../../application/recruiting-permission-guard';
import { SearchParams } from '../../domain/search-params';
import { type SearchResumeItem } from '../../domain/search-resume-item';
import { parseSearchResumeItem } from '../../infrastructure/hh/search-resume-item.schema';
import {
    InMemoryHhAccessToken,
    InMemoryHhResumeSearch,
    InMemoryRecruitingAccess,
} from '../support/in-memory-ports';

const search = SearchParams.create({ text: 'ВЭД' });

function item(n: number): SearchResumeItem {
    return parseSearchResumeItem({
        id: `r${String(n)}`,
        alternate_url: `https://hh.ru/resume/r${String(n)}`,
        title: `Менеджер ${String(n)}`,
        area: { name: 'Москва' },
        total_experience: { months: 24 },
    });
}

function setup(
    found: number,
    count: number,
): { access: InMemoryRecruitingAccess; hh: InMemoryHhResumeSearch; useCase: PreviewSearchUseCase } {
    const access = new InMemoryRecruitingAccess();
    access.allowed.add('u1');
    const hh = new InMemoryHhResumeSearch([
        { found, pages: 1, items: Array.from({ length: count }, (_, i) => item(i)) },
    ]);
    const useCase = new PreviewSearchUseCase(
        new RecruitingPermissionGuard(access, new InMemoryHhAccessToken()),
        hh,
    );
    return { access, hh, useCase };
}

describe('PreviewSearchUseCase', () => {
    it('один запрос страницы 0, до 5 примеров с должностью, городом и стажем', async () => {
        const { hh, useCase } = setup(350, 100);
        const result = await useCase.execute({ userId: 'u1', search });
        expect(hh.calls).toHaveLength(1);
        expect(hh.calls[0].page).toBe(0);
        expect(result.found).toBe(350);
        expect(result.available).toBe(350);
        expect(result.samples).toHaveLength(5);
        expect(result.samples[0]).toEqual({
            title: 'Менеджер 0',
            area: 'Москва',
            experienceMonths: 24,
        });
    });

    it('available ограничен глубиной 2000', async () => {
        const { useCase } = setup(5400, 3);
        const result = await useCase.execute({ userId: 'u1', search });
        expect(result.found).toBe(5400);
        expect(result.available).toBe(2000);
        expect(result.samples).toHaveLength(3);
    });

    it.each([
        ['авторизация', new HhAuthorizationLostError()],
        ['параметры', new HhInvalidParamsError('bad text')],
        ['лимит', new HhDailyLimitError()],
    ])('ошибка hh (%s) пробрасывается как есть', async (_name, error) => {
        const { hh, useCase } = setup(1, 1);
        hh.error = error;
        await expect(useCase.execute({ userId: 'u1', search })).rejects.toBe(error);
    });

    it('без права поиск не вызывается', async () => {
        const { access, hh, useCase } = setup(1, 1);
        access.allowed.clear();
        await expect(useCase.execute({ userId: 'u1', search })).rejects.toBeInstanceOf(
            RecruitingAccessDeniedError,
        );
        expect(hh.calls).toHaveLength(0);
    });
});
