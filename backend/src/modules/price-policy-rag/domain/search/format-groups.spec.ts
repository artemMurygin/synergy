import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FORMAT_GROUP_CODES, FORMAT_GROUPS, UNGROUPED_FORMATS } from './format-groups';

const SEED_PATH = join(process.cwd(), 'db/migrations/048_catalog_dictionaries.sql');

function seedFormatCodes(): string[] {
    const sql = readFileSync(SEED_PATH, 'utf8');
    const match = /INSERT INTO study_formats \(code, name\) VALUES([\s\S]*?);/.exec(sql);
    if (!match) throw new Error('В seed нет INSERT INTO study_formats');
    return [...match[1].matchAll(/\(\s*'([^']+)'\s*,/g)].map((m) => m[1]);
}

describe('FORMAT_GROUPS (D7)', () => {
    const seed = seedFormatCodes();
    const grouped = new Set(Object.values(FORMAT_GROUPS).flat());

    it('содержит четыре группы', () => {
        expect([...FORMAT_GROUP_CODES].sort()).toEqual(
            ['distance', 'evening_weekend', 'offline', 'part_time'].sort(),
        );
        expect(Object.keys(FORMAT_GROUPS).sort()).toEqual([...FORMAT_GROUP_CODES].sort());
    });

    it('каждый код формы из seed входит в группу или в список «без группы»', () => {
        const missing = seed.filter(
            (code) => !grouped.has(code) && !UNGROUPED_FORMATS.includes(code),
        );
        expect(missing).toEqual([]);
    });

    it('нет неизвестных кодов', () => {
        const unknown = [...grouped, ...UNGROUPED_FORMATS].filter((code) => !seed.includes(code));
        expect(unknown).toEqual([]);
    });

    it('код «без группы» не состоит ни в одной группе', () => {
        expect(UNGROUPED_FORMATS.filter((code) => grouped.has(code))).toEqual([]);
    });

    it('evening_weekend пересекается с другими группами (форма может быть в нескольких)', () => {
        expect(FORMAT_GROUPS.evening_weekend).toContain('pvo_full');
        expect(FORMAT_GROUPS.offline).toContain('pvo_full');
    });
});
