import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    catalogDictionariesFromSeed,
    createCatalogDictionaries,
} from '../../domain/catalog-dictionaries';
import {
    ADMISSION_BASE_SEED_NAMES,
    CATALOG_DICTIONARY_CODES,
    COURSE_KIND_SEED_NAMES,
    PROGRAM_LEVEL_SEED_NAMES,
    STUDY_FORMAT_SEED_NAMES,
} from '../../domain/catalog-dictionary-seed';

const MIGRATIONS = join(process.cwd(), 'db/migrations');
const sql048 = readFileSync(join(MIGRATIONS, '048_catalog_dictionaries.sql'), 'utf8');
const sql059 = readFileSync(join(MIGRATIONS, '059_catalog_dictionaries_editable.sql'), 'utf8');

/** Строки `('code', 'name')` из INSERT 048. */
function seedRows(table: string): { code: string; name: string }[] {
    const match = new RegExp(`INSERT INTO ${table} \\(code, name\\) VALUES([\\s\\S]*?);`).exec(
        sql048,
    );
    if (!match) throw new Error(`В seed нет INSERT INTO ${table}`);
    return [...match[1].matchAll(/\(\s*'([^']+)'\s*,\s*'([^']+)'\s*\)/g)].map((m) => ({
        code: m[1],
        name: m[2],
    }));
}

/** Пары (код, группа) из INSERT INTO study_format_groups в 059. */
function seedGroupPairs(): [string, string][] {
    const block = /FROM \(VALUES([\s\S]*?)\) AS g\(code, group_code\)/.exec(sql059);
    if (!block) throw new Error('В 059 нет VALUES групп форм');
    return [...block[1].matchAll(/\(\s*'([^']+)'\s*,\s*'([^']+)'\s*\)/g)].map((m) => [m[1], m[2]]);
}

/** Порядок и названия из UPDATE ... VALUES в 059. */
function updateRows(table: string): { code: string; name: string; order: number }[] {
    const match = new RegExp(`UPDATE ${table} AS d SET[^\\n]*\\(VALUES([\\s\\S]*?)\\) AS v`).exec(
        sql059,
    );
    if (!match) throw new Error(`В 059 нет UPDATE ${table}`);
    return [...match[1].matchAll(/\(\s*'([^']+)'\s*,\s*'([^']+)'\s*,\s*(\d+)\s*\)/g)].map((m) => ({
        code: m[1],
        name: m[2],
        order: Number(m[3]),
    }));
}

describe('createCatalogDictionaries', () => {
    const dictionaries = createCatalogDictionaries({
        programLevels: [
            { id: 2, code: 'МАГ', name: 'Магистратура', sortOrder: 20 },
            { id: 1, code: 'БАК', name: 'Бакалавриат', sortOrder: 10 },
        ],
        studyFormats: [
            {
                id: 1,
                code: 'pvo_full',
                name: 'ПВО очная',
                sortOrder: 1,
                groups: ['offline', 'evening_weekend'],
            },
            { id: 2, code: 'distance', name: 'Дистанционно', sortOrder: 2, groups: ['distance'] },
            { id: 3, code: 'tf', name: 'ТФ', sortOrder: 3, groups: [] },
        ],
        admissionBases: [{ id: 1, code: 'vo', name: 'ВО', sortOrder: 1 }],
        courseKinds: [{ id: 1, code: 'ПК', name: 'Повышение квалификации', sortOrder: 1 }],
    });

    it('сортирует значения по sortOrder и считает codes', () => {
        expect(dictionaries.programLevels.map((v) => v.code)).toEqual(['БАК', 'МАГ']);
        expect(dictionaries.codes.programLevels).toEqual(['БАК', 'МАГ']);
        expect(dictionaries.codes.studyFormats).toEqual(['pvo_full', 'distance', 'tf']);
    });

    it('считает nameByCode и orderByCode', () => {
        expect(dictionaries.nameByCode.programLevels).toEqual({
            БАК: 'Бакалавриат',
            МАГ: 'Магистратура',
        });
        expect(dictionaries.orderByCode.programLevels).toEqual({ БАК: 10, МАГ: 20 });
    });

    it('форма может входить в две группы, форма без групп - ни в одну', () => {
        expect(dictionaries.formatGroups).toEqual({
            distance: ['distance'],
            offline: ['pvo_full'],
            part_time: [],
            evening_weekend: ['pvo_full'],
        });
    });
});

describe('catalogDictionariesFromSeed', () => {
    const seed = catalogDictionariesFromSeed();

    it('содержит коды и названия seed-констант в порядке seed', () => {
        expect(seed.codes.programLevels).toEqual([...CATALOG_DICTIONARY_CODES.programLevels]);
        expect(seed.codes.admissionBases).toEqual([...CATALOG_DICTIONARY_CODES.admissionBases]);
        expect(seed.codes.studyFormats).toEqual([...CATALOG_DICTIONARY_CODES.studyFormats]);
        expect(seed.codes.courseKinds).toEqual([...CATALOG_DICTIONARY_CODES.courseKinds]);
        expect(seed.nameByCode.studyFormats).toEqual(STUDY_FORMAT_SEED_NAMES);
        expect(seed.nameByCode.programLevels).toEqual(PROGRAM_LEVEL_SEED_NAMES);
        expect(seed.nameByCode.admissionBases).toEqual(ADMISSION_BASE_SEED_NAMES);
        expect(seed.nameByCode.courseKinds).toEqual(COURSE_KIND_SEED_NAMES);
    });

    it.each([
        ['program_levels', 'programLevels'],
        ['admission_bases', 'admissionBases'],
        ['study_formats', 'studyFormats'],
        ['course_kinds', 'courseKinds'],
    ] as const)('%s совпадает с SQL 048 и порядком 059', (table, key) => {
        const rows048 = seedRows(table);
        expect(rows048.length).toBe(seed[key].length);
        expect(seed[key].map((v) => ({ code: v.code, name: v.name }))).toEqual(rows048);
        const rows059 = updateRows(table);
        expect(rows059.map((r) => ({ code: r.code, name: r.name }))).toEqual(rows048);
        expect(seed[key].map((v) => v.sortOrder)).toEqual(rows059.map((r) => r.order));
    });

    it('группы форм совпадают с SQL 059', () => {
        const fromSql = seedGroupPairs()
            .map(([code, group]) => `${group}:${code}`)
            .sort();
        const fromSeed = Object.entries(seed.formatGroups)
            .flatMap(([group, codes]) => codes.map((code) => `${group}:${code}`))
            .sort();
        expect(fromSeed).toEqual(fromSql);
    });

    it('tf без групп, pvo_full в offline и evening_weekend', () => {
        const tf = seed.studyFormats.find((f) => f.code === 'tf');
        const pvo = seed.studyFormats.find((f) => f.code === 'pvo_full');
        expect(tf?.groups).toEqual([]);
        expect([...(pvo?.groups ?? [])].sort()).toEqual(['evening_weekend', 'offline']);
    });
});
