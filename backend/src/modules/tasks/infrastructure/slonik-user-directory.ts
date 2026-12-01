import { Inject, Injectable } from '@nestjs/common';
import { sql, type DatabasePool } from 'slonik';
import { z } from 'zod';
import { PG_POOL } from '../../../database/postgres/database.constants';
import { formatFullName } from '../../../shared/people/full-name';
import { UserDirectory, type DirectoryUser } from '../domain/ports/user-directory.port';
import { userSearchWords } from '../domain/user-search-words';

const userRow = z.object({
    id: z.string(),
    login: z.string(),
    last_name: z.string().nullable(),
    first_name: z.string().nullable(),
    middle_name: z.string().nullable(),
});

const USER_SELECT = sql.fragment`
    SELECT u.id, u.login, p.last_name, p.first_name, p.middle_name
    FROM auth_users u
    LEFT JOIN auth_user_profiles p ON p.user_id = u.id`;

function toDirectoryUser(raw: unknown): DirectoryUser {
    const row = userRow.parse(raw);
    return {
        id: row.id,
        login: row.login,
        fullName: formatFullName(
            { lastName: row.last_name, firstName: row.first_name, middleName: row.middle_name },
            row.login,
        ),
    };
}

/** Reads users straight from the auth tables so that tasks does not depend on auth internals. */
@Injectable()
export class SlonikUserDirectory extends UserDirectory {
    constructor(@Inject(PG_POOL) private readonly pool: DatabasePool) {
        super();
    }

    async findByIds(ids: readonly string[]): Promise<DirectoryUser[]> {
        if (ids.length === 0) return [];
        const rows = await this.pool.any(sql.unsafe`
            ${USER_SELECT}
            WHERE u.id = ANY(${sql.array([...new Set(ids)], 'uuid')})`);
        return rows.map(toDirectoryUser);
    }

    async findActiveByIds(ids: readonly string[]): Promise<DirectoryUser[]> {
        if (ids.length === 0) return [];
        const rows = await this.pool.any(sql.unsafe`
            ${USER_SELECT}
            WHERE u.id = ANY(${sql.array([...new Set(ids)], 'uuid')}) AND u.is_active`);
        return rows.map(toDirectoryUser);
    }

    async searchActive(query: string, limit: number): Promise<DirectoryUser[]> {
        const words = userSearchWords(query);
        if (words.length === 0) return [];
        // LIKE wildcards of the query are escaped so that it is matched literally.
        const patterns = words.map((word) => `%${word.replace(/[\\%_]/g, '\\$&')}%`);
        const rows = await this.pool.any(sql.unsafe`
            ${USER_SELECT}
            WHERE u.is_active
              AND translate(
                      concat_ws(' ', u.login, p.last_name, p.first_name, p.middle_name),
                      'ёЁ', 'еЕ'
                  ) ILIKE ALL(${sql.array(patterns, 'text')})
            ORDER BY lower(u.login), u.id
            LIMIT ${limit}`);
        return rows.map(toDirectoryUser);
    }
}
