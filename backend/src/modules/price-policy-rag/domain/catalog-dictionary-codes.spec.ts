import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CATALOG_DICTIONARY_CODES } from './catalog-dictionary-codes';

const SEED_PATH = join(process.cwd(), 'db/migrations/048_catalog_dictionaries.sql');

function seedCodes(table: string): string[] {
    const sql = readFileSync(SEED_PATH, 'utf8');
    const match = new RegExp(`INSERT INTO ${table} \\(code, name\\) VALUES([\\s\\S]*?);`).exec(sql);
    if (!match) throw new Error(`В seed нет INSERT INTO ${table}`);
    return [...match[1].matchAll(/\(\s*'([^']+)'\s*,/g)].map((m) => m[1]);
}

describe('CATALOG_DICTIONARY_CODES', () => {
    it.each([
        ['program_levels', CATALOG_DICTIONARY_CODES.programLevels, 6],
        ['admission_bases', CATALOG_DICTIONARY_CODES.admissionBases, 4],
        ['study_formats', CATALOG_DICTIONARY_CODES.studyFormats, 24],
        ['course_kinds', CATALOG_DICTIONARY_CODES.courseKinds, 10],
    ])('коды %s совпадают с seed 048', (table, codes, size) => {
        const expected = seedCodes(table);
        expect(expected).toHaveLength(size);
        expect(new Set(codes)).toEqual(new Set(expected));
        expect(codes).toHaveLength(new Set(codes).size);
    });
});
