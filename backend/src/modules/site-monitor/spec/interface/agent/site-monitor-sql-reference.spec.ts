import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SITE_MONITOR_SQL_REFERENCE } from '../../../interface/agent/site-monitor-sql-reference';

const MIGRATION = join(
    __dirname,
    '../../../../../../db/migrations/063_site_monitor_analytics_views.sql',
);

/** Представления и их столбцы из миграции: псевдонимы `AS name` до верхнего FROM каждого CREATE VIEW. */
function migrationViews(): Map<string, string[]> {
    const sql = readFileSync(MIGRATION, 'utf8');
    const views = new Map<string, string[]>();
    const parts = sql.split(/^CREATE VIEW /m).slice(1);
    for (const part of parts) {
        const name = /^(\w+) AS/.exec(part)?.[1];
        if (name === undefined) throw new Error('view name not found');
        const select = part.split(/^FROM /m)[0] ?? '';
        const columns = [...select.matchAll(/\bAS\s+(\w+)\s*(?:,|$)/gm)].map((m) => m[1]);
        views.set(name, columns);
    }
    return views;
}

/** Строки `- sm_имя(столбцы): ...` справочника. */
function referenceViews(): Map<string, string[]> {
    const views = new Map<string, string[]>();
    for (const m of SITE_MONITOR_SQL_REFERENCE.matchAll(/^- (sm_\w+)\(([^)]*)\):/gm)) {
        views.set(
            m[1],
            m[2].split(',').map((c) => c.trim()),
        );
    }
    return views;
}

describe('SITE_MONITOR_SQL_REFERENCE', () => {
    it('parses the migration into seven views', () => {
        expect([...migrationViews().keys()]).toEqual([
            'sm_days',
            'sm_cards',
            'sm_card_pages',
            'sm_blocks',
            'sm_pages_added',
            'sm_pages_removed',
            'sm_unreliable',
        ]);
    });

    it('lists exactly the views and columns of migration 063', () => {
        const fromMigration = migrationViews();
        const fromReference = referenceViews();
        expect([...fromReference.keys()].sort()).toEqual([...fromMigration.keys()].sort());
        for (const [view, columns] of fromMigration) {
            expect(fromReference.get(view), view).toEqual(columns);
        }
    });

    it('states the counting rules', () => {
        expect(SITE_MONITOR_SQL_REFERENCE).toContain('(date, card_key)');
        expect(SITE_MONITOR_SQL_REFERENCE).toMatch(/count\(DISTINCT date\) по sm_card_pages/);
        expect(SITE_MONITOR_SQL_REFERENCE).toMatch(/одна карточка охватывает несколько страниц/);
        expect(SITE_MONITOR_SQL_REFERENCE).toMatch(/blocks_changed — размер правки/);
        expect(SITE_MONITOR_SQL_REFERENCE).toMatch(/sm_unreliable[^\n]*только примеры/);
        expect(SITE_MONITOR_SQL_REFERENCE).toMatch(/полные числа[^\n]*sm_days/);
    });

    it('has five recipes using only known views', () => {
        const recipes = SITE_MONITOR_SQL_REFERENCE.split('РЕЦЕПТЫ:')[1] ?? '';
        expect(recipes.match(/^\d\. /gm)).toHaveLength(5);
        expect(recipes).toMatch(/generate_series/);
        expect(recipes).toMatch(/after_text/);
        expect(recipes).toMatch(/before_text/);
        const known = new Set(migrationViews().keys());
        for (const used of recipes.match(/\bsm_\w+/g) ?? [])
            expect(known.has(used), used).toBe(true);
    });
});
