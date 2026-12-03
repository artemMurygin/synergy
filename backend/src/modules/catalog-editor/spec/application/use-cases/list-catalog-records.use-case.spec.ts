import { describe, expect, it } from 'vitest';
import { ListCatalogRecordsUseCase } from '../../../application/use-cases/list-catalog-records.use-case';
import { CatalogEditForbiddenError } from '../../../domain/errors';
import {
    CatalogEditorQueryPort,
    type CatalogRecordListQuery,
    type CatalogRecordPage,
} from '../../../domain/ports/catalog-editor-query.port';
import { EDITOR, FakeAccess } from '../../support/catalog-use-case-doubles';

class FakeQuery extends CatalogEditorQueryPort {
    queries: CatalogRecordListQuery[] = [];
    page: CatalogRecordPage = { items: [], total: 581, page: 12, pageSize: 50 };

    list(query: CatalogRecordListQuery): Promise<CatalogRecordPage> {
        this.queries.push(query);
        return Promise.resolve(this.page);
    }
    organisations = (): never => {
        throw new Error('не используется');
    };
    qualificationProjects = (): never => {
        throw new Error('не используется');
    };
    dictionaries = (): never => {
        throw new Error('не используется');
    };
    impact = (): never => {
        throw new Error('не используется');
    };
    sourceIdsUsing = (): never => {
        throw new Error('не используется');
    };
}

const QUERY: CatalogRecordListQuery = {
    kind: 'program',
    q: 'психолог',
    level: 'БАК',
    sort: 'title',
    page: 12,
    pageSize: 50,
};

describe('ListCatalogRecordsUseCase', () => {
    it('нет права: 403, запрос к данным не уходит', async () => {
        const access = new FakeAccess();
        access.allowed = false;
        const query = new FakeQuery();

        await expect(
            new ListCatalogRecordsUseCase(access, query).execute({ editor: EDITOR, query: QUERY }),
        ).rejects.toBeInstanceOf(CatalogEditForbiddenError);
        expect(query.queries).toEqual([]);
    });

    it('пробрасывает запрос и возвращает страницу как есть', async () => {
        const access = new FakeAccess();
        const query = new FakeQuery();

        const page = await new ListCatalogRecordsUseCase(access, query).execute({
            editor: EDITOR,
            query: QUERY,
        });

        expect(query.queries).toEqual([QUERY]);
        expect(page).toBe(query.page);
        expect(access.calls).toEqual([EDITOR.userId]);
    });
});
